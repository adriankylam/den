"""Asks for the API key, in Settings > Devices & services."""

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_API_KEY, CONF_URL
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import DogearError, DogearKeyError, DogearList
from .const import DEFAULT_URL, DOMAIN

KEY = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))
FORM = vol.Schema(
    {
        vol.Required(CONF_API_KEY): KEY,
        vol.Required(CONF_URL, default=DEFAULT_URL): TextSelector(
            TextSelectorConfig(type=TextSelectorType.URL)
        ),
    }
)


class DogearConfigFlow(ConfigFlow, domain=DOMAIN):
    """One entry for each list."""

    VERSION = 1

    async def _check(
        self, url: str, key: str
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        """Return the list the key is for, or what to show on the form."""
        if not url.startswith("https://"):
            return None, {CONF_URL: "not_https"}
        try:
            data = await DogearList(
                async_get_clientsession(self.hass), url, key
            ).read()
        except DogearKeyError:
            return None, {CONF_API_KEY: "invalid_auth"}
        except DogearError:
            return None, {"base": "cannot_connect"}
        return data["list"], {}

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Add a list."""
        errors: dict[str, str] = {}
        if user_input is not None:
            url = user_input[CONF_URL].strip().rstrip("/")
            key = user_input[CONF_API_KEY].strip()
            found, errors = await self._check(url, key)
            if found:
                await self.async_set_unique_id(found["id"])
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=found["name"], data={CONF_URL: url, CONF_API_KEY: key}
                )
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(FORM, user_input),
            errors=errors,
        )

    async def async_step_reauth(
        self, entry_data: Mapping[str, Any]
    ) -> ConfigFlowResult:
        """The key stopped working."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for a new key for the same list."""
        errors: dict[str, str] = {}
        entry = self._get_reauth_entry()
        if user_input is not None:
            key = user_input[CONF_API_KEY].strip()
            found, errors = await self._check(entry.data[CONF_URL], key)
            if found:
                await self.async_set_unique_id(found["id"])
                self._abort_if_unique_id_mismatch(reason="another_list")
                return self.async_update_reload_and_abort(
                    entry, data_updates={CONF_API_KEY: key}
                )
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_API_KEY): KEY}),
            errors=errors,
        )
