"""The add-on in Home Assistant, against a real local Dogear (../../tests/serve.mjs).

Run from apps/dogear/home-assistant:
    pip install pytest-homeassistant-custom-component
    pytest tests -p no:cacheprovider
"""

import json
import os
import subprocess
import urllib.request
from pathlib import Path
from unittest.mock import patch

import pytest
import pytest_socket
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.config_entries import SOURCE_USER, ConfigEntryState
from homeassistant.exceptions import HomeAssistantError

APP = Path(__file__).parents[2]
PORT = int(os.environ.get("PORT", "8799"))
URL = f"http://127.0.0.1:{PORT}"  # an address: the test kit turns name lookups off
LIST = "todo.family_to_dos"


@pytest.fixture(name="mock_bluetooth_adapters", scope="session")
def _no_bluetooth():
    """Not needed here, and the test kit's own one breaks on some versions."""


@pytest.fixture
def hass_config_dir():
    """Where Home Assistant looks for custom_components."""
    return str(Path(__file__).parents[1])


@pytest.fixture(autouse=True)
def _custom(enable_custom_integrations, socket_enabled):
    pytest_socket.socket_allow_hosts(["127.0.0.1", "localhost", "::1"])


def page(method, path, body=None):
    """What Dogear's own page does."""
    req = urllib.request.Request(
        URL + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"x-dogear": "1", "origin": f"http://localhost:{PORT}", "content-type": "application/json"},
    )
    with urllib.request.urlopen(req) as res:
        return json.load(res)


@pytest.fixture(name="key")
def _key(_custom):
    proc = subprocess.Popen(
        ["node", "--no-warnings", "--import", "../../packages/testing/cf-shim.mjs", "tests/serve.mjs"],
        cwd=APP,
        env={**os.environ, "PORT": str(PORT)},
        stdout=subprocess.PIPE,
    )
    proc.stdout.readline()
    page("POST", "/api/v1/tasks/batch", {
        "projects": [{"id": "listFamily01", "name": "Family to-dos", "pos": "m"}],
        "tasks": [{"id": "taskFamily01", "title": "Milk", "project_id": "listFamily01", "pos": "m",
                   "priority": 4, "due": "2027-02-01", "time": "09:30"}],
    })
    yield page("POST", "/api/v1/keys", {"name": "HA", "scope": "list", "list_id": "listFamily01"})["secret"]
    proc.terminate()
    proc.wait()


async def setup(hass, key):
    entry = MockConfigEntry(domain="dogear", title="Family to-dos", unique_id="listFamily01", data={"url": URL, "api_key": key})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def items(hass):
    r = await hass.services.async_call("todo", "get_items", {"status": ["needs_action", "completed"]},
                                       target={"entity_id": LIST}, blocking=True, return_response=True)
    return {x["summary"]: x for x in r[LIST]["items"]}


async def do(hass, action, **data):
    await hass.services.async_call("todo", action, data, target={"entity_id": LIST}, blocking=True)


def dogear():
    return {t["title"]: t for t in page("GET", "/api/v1/tasks")["tasks"]}


async def test_list_both_ways(hass, key):
    await hass.config.async_set_time_zone("Australia/Perth")
    entry = await setup(hass, key)
    assert hass.states.get(LIST).state == "1"
    # 9:30 in Melbourne, seen from Perth.
    assert (await items(hass))["Milk"]["due"] == "2027-02-01T06:30:00+08:00"

    # Added in Home Assistant, there in Dogear.
    await do(hass, "add_item", item="Bread #2 tomorrow", description="Rye", due_date="2027-02-03")
    t = dogear()["Bread #2 tomorrow"]
    assert (t["project_id"], t["notes"], t["due"], t["time"]) == ("listFamily01", "Rye", "2027-02-03", None)
    await do(hass, "add_item", item="Pick up", due_datetime="2027-02-03 15:00:00")
    assert dogear()["Pick up"]["time"] == "18:00"
    assert hass.states.get(LIST).state == "3"

    # Changed in Dogear meanwhile: a tick in Home Assistant keeps that change.
    row = dogear()["Milk"]
    page("POST", "/api/v1/tasks/batch", {"tasks": [{**row, "title": "Oat milk"}]})
    await do(hass, "update_item", item="Milk", status="completed")
    t = dogear()["Oat milk"]
    assert t["done_at"] and t["time"] == "09:30"
    assert (await items(hass))["Oat milk"]["status"] == "completed"
    await do(hass, "update_item", item="Oat milk", status="needs_action", rename="Soy milk")
    assert dogear()["Soy milk"]["done_at"] is None

    # Deleted, and ticked ones cleared.
    await do(hass, "remove_item", item=["Pick up", "Bread #2 tomorrow"])
    await do(hass, "update_item", item="Soy milk", status="completed")
    await do(hass, "remove_completed_items")
    assert dogear() == {}

    # A change Dogear refuses is shown, not lost quietly.
    k = page("GET", "/api/v1/keys")["keys"][0]["id"]
    page("DELETE", f"/api/v1/keys/{k}")
    with pytest.raises(HomeAssistantError, match="API key"):
        await do(hass, "add_item", item="x")
    await hass.async_block_till_done()
    assert [f["context"]["source"] for f in hass.config_entries.flow.async_progress()] == ["reauth"]
    assert await hass.config_entries.async_unload(entry.entry_id)


async def test_adding_it(hass, key):
    async def form(data):
        flow = await hass.config_entries.flow.async_init("dogear", context={"source": SOURCE_USER})
        r = await hass.config_entries.flow.async_configure(flow["flow_id"], data)
        await hass.async_block_till_done()
        return r

    assert (await form({"api_key": key, "url": URL}))["errors"] == {"url": "not_https"}
    # The local Dogear has no https, so its address is swapped in below the form's own check.
    from custom_components.dogear.api import DogearList

    real = DogearList.__init__
    with patch.object(DogearList, "__init__", lambda self, s, url, k: real(self, s, URL, k)):
        wrong = "dgk_" + "x" * 40
        assert (await form({"api_key": wrong, "url": "https://d.test"}))["errors"] == {"api_key": "invalid_auth"}
        r = await form({"api_key": f" {key} ", "url": "https://d.test/"})
        assert (r["type"], r["title"]) == ("create_entry", "Family to-dos")
        assert r["result"].state is ConfigEntryState.LOADED
        assert hass.states.get(LIST).state == "1"
        assert (await form({"api_key": key, "url": "https://d.test"}))["reason"] == "already_configured"

        # A new key after the old one is gone.
        page("DELETE", f"/api/v1/keys/{page('GET', '/api/v1/keys')['keys'][0]['id']}")
        await r["result"].runtime_data.async_refresh()
        await hass.async_block_till_done()
        flow = next(f for f in hass.config_entries.flow.async_progress() if f["context"]["source"] == "reauth")
        new = page("POST", "/api/v1/keys", {"scope": "list", "list_id": "listFamily01"})["secret"]
        r2 = await hass.config_entries.flow.async_configure(flow["flow_id"], {"api_key": new})
        assert r2["reason"] == "reauth_successful"
        await hass.async_block_till_done()
        assert r["result"].data["api_key"] == new


async def test_not_there(hass, key):
    from custom_components.dogear.api import DogearError, DogearList

    with patch.object(DogearList, "read", side_effect=DogearError("Dogear could not be reached")):
        entry = await setup(hass, key)
    assert entry.state is ConfigEntryState.SETUP_RETRY
