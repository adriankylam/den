"""Reads the list once a minute."""

import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import DogearError, DogearKeyError, DogearList
from .const import DOMAIN, UPDATE_EVERY

_LOGGER = logging.getLogger(__name__)

type DogearConfigEntry = ConfigEntry[DogearCoordinator]


class DogearCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Holds the last answer from Dogear."""

    config_entry: DogearConfigEntry

    def __init__(
        self, hass: HomeAssistant, entry: DogearConfigEntry, api: DogearList
    ) -> None:
        """Set up the once-a-minute read."""
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=UPDATE_EVERY,
        )
        self.api = api

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self.api.read()
        except DogearKeyError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except DogearError as err:
            raise UpdateFailed(str(err)) from err
