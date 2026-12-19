from typing import Any

import httpx

from rosteriq.config import settings


class DatabaseError(Exception):
    pass


class SupabaseDatabase:

    def __init__(self):
        self.base_url = (
            settings.supabase_url.rstrip("/") + "/rest/v1"
        )

        self.client = httpx.Client(
            base_url=self.base_url,
            headers={
                "apikey": (
                    settings.supabase_secret_key
                    .get_secret_value()
                ),
                "Content-Type": "application/json"
            },
            timeout=30.0
        )

    def _request(
        self,
        method: str,
        path: str,
        **kwargs
    ) -> Any:

        try:
            response = self.client.request(
                method,
                path,
                **kwargs
            )
        except httpx.RequestError as exc:
            raise DatabaseError(
                "Supabase connection failed"
            ) from exc

        if not response.is_success:
            raise DatabaseError(
                f"Database request failed: "
                f"HTTP {response.status_code}"
            )

        if not response.content:
            return None

        return response.json()

    def select(
        self,
        table: str,
        columns: str = "*",
        filters: dict | None = None,
        order: str = "id.asc"
    ) -> list[dict]:

        records = []
        offset = 0
        page_size = 500

        while True:
            params = {
                "select": columns,
                "order": order,
                "limit": page_size,
                "offset": offset
            }

            if filters:
                params.update(filters)

            page = self._request(
                "GET",
                f"/{table}",
                params=params
            )

            records.extend(page)

            if len(page) < page_size:
                break

            offset += page_size

        return records

    def insert(
        self,
        table: str,
        data: dict | list[dict]
    ) -> list[dict]:

        return self._request(
            "POST",
            f"/{table}",
            json=data,
            headers={
                "Prefer": "return=representation"
            }
        )

    def update(
        self,
        table: str,
        data: dict,
        filters: dict
    ) -> list[dict]:

        if not filters:
            raise ValueError(
                "Update requires filters"
            )

        return self._request(
            "PATCH",
            f"/{table}",
            params=filters,
            json=data,
            headers={
                "Prefer": "return=representation"
            }
        )

    def delete(
        self,
        table: str,
        filters: dict
    ) -> list[dict]:

        if not filters:
            raise ValueError(
                "Delete requires filters"
            )

        return self._request(
            "DELETE",
            f"/{table}",
            params=filters,
            headers={
                "Prefer": "return=representation"
            }
        )

    def rpc(
        self,
        function_name: str,
        arguments: dict
    ) -> Any:

        return self._request(
            "POST",
            f"/rpc/{function_name}",
            json=arguments
        )

    def health_check(self) -> bool:

        self._request(
            "GET",
            "/pods",
            params={
                "select": "id",
                "limit": 1
            }
        )

        return True

    def close(self):
        self.client.close()


db = SupabaseDatabase()
