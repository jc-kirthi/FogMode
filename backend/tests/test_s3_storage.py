from unittest.mock import Mock

import pytest

from backend.storage.s3 import RailMistS3Storage


def test_s3_dataset_upload_and_owner_authorized_signed_url(monkeypatch):
    monkeypatch.setenv("DATA_BUCKET", "test-bucket")
    monkeypatch.setenv("AWS_REGION", "ap-south-1")
    storage = RailMistS3Storage()
    storage._client = Mock()
    storage._client.head_object.return_value = {"Metadata": {"owner-id": "user-a"}}
    storage._client.generate_presigned_url.return_value = "https://signed.example/download"

    assert storage.put_historical_dataset(
        key="datasets/user-a/trains.json",
        data=b"[]",
        owner_id="user-a",
        metadata={"dataset_type": "historical"},
    ) == "datasets/user-a/trains.json"
    assert storage.signed_download_url("datasets/user-a/trains.json", "user-a") == "https://signed.example/download"


def test_s3_rejects_owner_mismatch(monkeypatch):
    monkeypatch.setenv("DATA_BUCKET", "test-bucket")
    storage = RailMistS3Storage()
    storage._client = Mock()
    storage._client.head_object.return_value = {"Metadata": {"owner-id": "user-a"}}
    with pytest.raises(PermissionError):
        storage.signed_download_url("datasets/user-a/trains.json", "user-b")
