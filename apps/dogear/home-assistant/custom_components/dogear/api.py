"""A small client for one Dogear list (apps/dogear/src/listapi.js)."""

from typing import Any

from aiohttp import ClientError, ClientSession, ClientTimeout

TIMEOUT = ClientTimeout(total=15)
# What Dogear calls a key it doesn't know, or one that isn't for a list.
BAD_KEY = {"key_signin", "wrong_key"}


class DogearError(Exception):
    """Dogear could not be reached, or said no."""


class DogearKeyError(DogearError):
    """The key is wrong, was removed, or is not for one list."""


class DogearList:
    """The one list an API key is for."""

    def __init__(self, session: ClientSession, url: str, key: str) -> None:
        """Keep the address and the key."""
        self._session = session
        self._base = f"{url.rstrip('/')}/api/ext/v1/list"
        self._headers = {"Authorization": f"Bearer {key}"}

    async def _call(
        self, method: str, path: str = "", data: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        try:
            async with self._session.request(
                method,
                f"{self._base}{path}",
                json=data,
                headers=self._headers,
                timeout=TIMEOUT,
                allow_redirects=False,
            ) as res:
                try:
                    body = await res.json()
                except (ValueError, ClientError):
                    body = None
                if res.ok and isinstance(body, dict):
                    return body
                if not isinstance(body, dict):
                    # A page instead of an answer: something in front of Dogear.
                    raise DogearError(f"Dogear did not answer properly ({res.status})")
                message = str(body.get("error") or f"Dogear answered {res.status}")
                if body.get("code") in BAD_KEY:
                    raise DogearKeyError(message)
                raise DogearError(message)
        except (ClientError, TimeoutError) as err:
            raise DogearError("Dogear could not be reached") from err

    async def read(self) -> dict[str, Any]:
        """Return {"list": {"id", "name"}, "items": [...]}."""
        return await self._call("GET")

    async def add(self, data: dict[str, Any]) -> None:
        """Add an item."""
        await self._call("POST", "/items", data)

    async def change(self, item_id: str, data: dict[str, Any]) -> None:
        """Change the given fields of an item."""
        await self._call("PATCH", f"/items/{item_id}", data)

    async def delete(self, item_id: str) -> None:
        """Delete an item."""
        await self._call("DELETE", f"/items/{item_id}")
