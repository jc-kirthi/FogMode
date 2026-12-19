"""Pydantic API schemas for Dhundh - Fog Mode."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field

from backend.core import DataSourceKind, FogSeverity, StationLayout


class TrainLegIn(BaseModel):
    train_number: str = Field(..., min_length=1, max_length=20)
    train_name: str = Field(..., min_length=1, max_length=100)
    origin_station: str = Field(..., min_length=2, max_length=16)
    destination_station: str = Field(..., min_length=2, max_length=16)
    scheduled_departure: datetime
    scheduled_arrival: datetime
    platform: Optional[str] = None
    platform_verified: bool = False


class TravellerProfileIn(BaseModel):
    elderly: bool = False
    luggage_count: int = Field(0, ge=0, le=10)
    heavy_luggage: bool = False
    wheelchair: bool = False
    walking_speed: str = Field("normal", pattern="^(slow|normal|brisk)$")
    alert_tone: str = Field("standard", pattern="^(gentle|standard|early)$")
    language: str = Field("en", pattern="^(en|hi)$")
    early_threshold_enabled: bool = True
    custom_act_threshold: Optional[float] = Field(None, ge=0.25, le=0.70)
    sns_sms: Optional[str] = None
    sns_email: Optional[str] = None
    sns_push_enabled: bool = True


class CandidateTrainIn(BaseModel):
    train_number: str
    train_name: str
    origin_station: str
    destination_station: str
    scheduled_departure: datetime
    scheduled_arrival: datetime
    estimated_delay_minutes: float = Field(0.0, ge=0.0)
    boarding_cutoff_minutes: int = Field(3, ge=1, le=30)
    platform: Optional[str] = None
    platform_verified: bool = False
    source: DataSourceKind = DataSourceKind.USER_INPUT


class CreateJourneyRequest(BaseModel):
    journey_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=120)
    leg1: TrainLegIn
    leg2: TrainLegIn
    junction_station: str = Field(..., min_length=2, max_length=16)
    station_layout: StationLayout = StationLayout.MAJOR_JUNCTION_OVERBRIDGE
    boarding_cutoff_minutes: int = Field(3, ge=1, le=30)
    corridor_id: str = Field("NORTH_FOG_CORRIDOR", min_length=2, max_length=40)
    traveller: TravellerProfileIn = Field(default_factory=TravellerProfileIn)
    candidates: list[CandidateTrainIn] = Field(default_factory=list)


class UpdateJourneyRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=120)
    leg1: Optional[TrainLegIn] = None
    leg2: Optional[TrainLegIn] = None
    junction_station: Optional[str] = Field(None, min_length=2, max_length=16)
    station_layout: Optional[StationLayout] = None
    boarding_cutoff_minutes: Optional[int] = Field(None, ge=1, le=30)
    corridor_id: Optional[str] = Field(None, min_length=2, max_length=40)


class TrainObservationIn(BaseModel):
    train_number: str
    observed_at: datetime
    delay_minutes: float = Field(..., ge=0.0, le=720.0)
    source: DataSourceKind = DataSourceKind.SIMULATION_REPLAY
    source_name: str = "Simulation Feed"
    platform: Optional[str] = None
    platform_verified: bool = False
    note: str = ""


class CorridorObservationIn(BaseModel):
    train_number: str
    train_name: str
    corridor_id: str
    delay_minutes: float = Field(..., ge=0.0, le=720.0)
    observed_at: datetime
    source: DataSourceKind = DataSourceKind.SIMULATION_REPLAY
    distance_ahead_km: float = Field(40.0, ge=0.0)


class IngestObservationRequest(BaseModel):
    journey_id: str
    evaluated_at: Optional[datetime] = None
    leg1_observation: Optional[TrainObservationIn] = None
    leg2_observation: Optional[TrainObservationIn] = None
    corridor_observations: list[CorridorObservationIn] = Field(default_factory=list)
    force_platform_alert: bool = False


class PlatformChangeRequest(BaseModel):
    leg: str = Field("leg2", pattern="^(leg1|leg2)$")
    platform: str = Field(..., min_length=1, max_length=10)
    verified: bool = True
    evaluated_at: Optional[datetime] = None


class WhatIfRequest(BaseModel):
    leg1_delay_minutes: float = Field(..., ge=0.0, le=360.0)
    leg2_delay_minutes: float = Field(0.0, ge=0.0, le=360.0)
    transfer_adjustment_minutes: float = Field(0.0, ge=-15.0, le=45.0)
    observation_age_minutes: float = Field(2.0, ge=0.0, le=120.0)
    leg1_platform_override: Optional[str] = None
    leg1_platform_verified_override: Optional[bool] = None
    leg2_platform_override: Optional[str] = None
    leg2_platform_verified_override: Optional[bool] = None
    fog_severity_override: Optional[FogSeverity] = None
    evaluated_at: Optional[datetime] = None


class DisarmJourneyRequest(BaseModel):
    outcome: str = Field("COMPLETED", min_length=2, max_length=60)
    caught_original_leg2: Optional[bool] = None
    took_backup_train: Optional[str] = None
    notes: str = ""


class HistoricalDatasetUploadRequest(BaseModel):
    key: str = Field(..., min_length=1, max_length=512)
    content_base64: str = Field(..., min_length=1)
    metadata: dict[str, str] = Field(default_factory=dict)


class ReplayStepRequest(BaseModel):
    scenario_id: str = "ananya_winter_fog"
    step_index: int = Field(..., ge=0)
