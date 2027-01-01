"""Dogear: one of its to-do lists, in Home Assistant."""

from homeassistant.const import CONF_API_KEY, CONF_URL, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import DogearList
from .coordinator import DogearConfigEntry, DogearCoordinator

PLATFORMS = [Platform.TODO]


async def async_setup_entry(hass: HomeAssistant, entry: DogearConfigEntry) -> bool:
    """Read the list, then add its entity."""
    api = DogearList(
        async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_API_KEY]
    )
    coordinator = DogearCoordinator(hass, entry, api)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: DogearConfigEntry) -> bool:
    """Take the entity away."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
