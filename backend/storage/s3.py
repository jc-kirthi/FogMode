from __future__ import annotations

import os
from typing import Any


class RailMistS3Storage:
    def __init__(self, bucket_name: str | None = None) -> None:
        try:
            import boto3
        except ImportError as exc:
            raise RuntimeError("S3 storage requires boto3.") from exc
        self.bucket_name = bucket_name or os.getenv("DATA_BUCKET")
        if not self.bucket_name:
            raise RuntimeError("DATA_BUCKET is required for S3 storage.")
        self._client = boto3.client("s3", region_name=os.getenv("AWS_REGION", "ap-south-1"))

    def put_historical_dataset(
        self,
        *,
        key: str,
        data: bytes,
        owner_id: str,
        metadata: dict[str, str] | None = None,
    ) -> str:
        if not key or ".." in key or key.startswith("/"):
            raise ValueError("Invalid object key.")
        if not data:
            raise ValueError("Dataset must not be empty.")
        object_metadata = {"owner-id": owner_id}
        if metadata:
            for name, value in metadata.items():
                if not name or not value:
                    raise ValueError("Dataset metadata names and values are required.")
                object_metadata[name.lower().replace("_", "-")] = value
        self._client.put_object(
            Bucket=self.bucket_name,
            Key=key,
            Body=data,
            Metadata=object_metadata,
            ServerSideEncryption="AES256",
        )
        return key

    def signed_download_url(self, key: str, owner_id: str, expires_seconds: int = 300) -> str:
        if not key or ".." in key or key.startswith("/"):
            raise ValueError("Invalid object key.")
        if expires_seconds <= 0 or expires_seconds > 900:
            raise ValueError("Signed URL expiry must be between 1 and 900 seconds.")
        head = self._client.head_object(Bucket=self.bucket_name, Key=key)
        if head.get("Metadata", {}).get("owner-id") != owner_id:
            raise PermissionError("Forbidden")
        return self._client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket_name, "Key": key},
            ExpiresIn=expires_seconds,
        )
