"""The list as a to-do entity."""

from collections.abc import Awaitable
from datetime import date, datetime
from typing import Any, override

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .api import DogearError
from .coordinator import DogearConfigEntry, DogearCoordinator

# Dogear keeps times as Melbourne clock times.
DOGEAR_TZ = "Australia/Melbourne"


async def async_setup_entry(
    hass: HomeAssistant,
    entry: DogearConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add the list."""
    zone = await dt_util.async_get_time_zone(DOGEAR_TZ)
    async_add_entities([DogearTodoList(entry.runtime_data, zone)])


class DogearTodoList(CoordinatorEntity[DogearCoordinator], TodoListEntity):
    """One Dogear list. Dogear holds the items; nothing is kept here."""

    _attr_icon = "mdi:format-list-checks"
    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        | TodoListEntityFeature.SET_DUE_DATE_ON_ITEM
        | TodoListEntityFeature.SET_DUE_DATETIME_ON_ITEM
        | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
    )

    def __init__(self, coordinator: DogearCoordinator, zone: Any) -> None:
        """Name the entity after the list."""
        super().__init__(coordinator)
        self._zone = zone
        self._attr_unique_id = coordinator.data["list"]["id"]
        self._attr_name = coordinator.data["list"]["name"]

    @property
    @override
    def todo_items(self) -> list[TodoItem]:
        """Return the items, open ones first."""
        return [
            TodoItem(
                uid=x["id"],
                summary=x["title"],
                status=TodoItemStatus.COMPLETED
                if x["done"]
                else TodoItemStatus.NEEDS_ACTION,
                due=self._due(x),
                description=x["notes"] or None,
            )
            for x in self.coordinator.data["items"]
        ]

    def _due(self, x: dict[str, Any]) -> date | datetime | None:
        if not x["due"]:
            return None
        day = date.fromisoformat(x["due"])
        if not x["time"]:
            return day
        at = datetime.fromisoformat(f"{x['due']}T{x['time']}")
        return dt_util.as_local(at.replace(tzinfo=self._zone))

    def _fields(self, item: TodoItem) -> dict[str, Any]:
        """Return an item the way Dogear keeps it."""
        due = item.due
        time = None
        if isinstance(due, datetime):
            due = due.astimezone(self._zone)
            time = due.strftime("%H:%M")
            due = due.date()
        return {
            "title": item.summary or "",
            "notes": item.description or "",
            "due": due.isoformat() if due else None,
            "time": time,
            "done": item.status == TodoItemStatus.COMPLETED,
        }

    async def _do(self, change: Awaitable[None]) -> None:
        """Make the change, then show what Dogear has now."""
        try:
            await change
        except DogearError as err:
            raise HomeAssistantError(str(err)) from err
        finally:
            await self.coordinator.async_refresh()

    @override
    async def async_create_todo_item(self, item: TodoItem) -> None:
        """Add an item."""
        data = self._fields(item)
        del data["done"]
        await self._do(self.coordinator.api.add(data))

    @override
    async def async_update_todo_item(self, item: TodoItem) -> None:
        """Send only what changed, so an edit made in Dogear meanwhile is kept."""
        assert item.uid
        new = self._fields(item)
        old = next((x for x in self.coordinator.data["items"] if x["id"] == item.uid), {})
        data = {k: v for k, v in new.items() if k not in old or old[k] != v}
        if data:
            await self._do(self.coordinator.api.change(item.uid, data))

    @override
    async def async_delete_todo_items(self, uids: list[str]) -> None:
        """Delete items."""

        async def delete_all() -> None:
            for uid in uids:
                await self.coordinator.api.delete(uid)

        await self._do(delete_all())
