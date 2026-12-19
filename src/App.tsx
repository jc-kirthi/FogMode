import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type CreateJourneyPayload } from './api/client';
import type {
  DataSourceKind,
  FullReplayResult,
  HealthResponse,
  JourneyDetailResponse,
  JourneySummaryItem,
  ProviderRegistryResponse,
  ReplayScenarioMeta,
  ReplayStepResult,
  TravellerProfile,
} from './api/types';
import { AppShell } from './components/AppShell';
import { AtmosphereEngine } from './components/AtmosphereEngine';
import type { Lang, NavSection } from './i18n/translations';
import {
  getTimeBasedTheme,
  type AtmosphereThemeSetting,
  type FogIntensity,
} from './lib/atmosphere';
import {
  getLastActiveJourneyId,
  loadJourneyOfflineSnapshot,
  loadReplayBenchmark,
  saveJourneyOfflineSnapshot,
  saveReplayBenchmark,
} from './lib/offlineCache';
import { AlternativesView } from './views/AlternativesView';
import { ConnectionRiskView } from './views/ConnectionRiskView';
import { DashboardView } from './views/DashboardView';
import { FogIntelligenceView } from './views/FogIntelligenceView';
import { HomeView } from './views/HomeView';
import { JourneyHistoryView } from './views/JourneyHistoryView';
import { MyJourneyView } from './views/MyJourneyView';
import { NotificationsView } from './views/NotificationsView';
import { PassengerProfileView } from './views/PassengerProfileView';
import { WhatIfView } from './views/WhatIfView';

export function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [section, setSection] = useState<NavSection>('home');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [journeys, setJourneys] = useState<JourneySummaryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => getLastActiveJourneyId());
  const [detail, setDetail] = useState<JourneyDetailResponse | null>(null);
  const [scenarios, setScenarios] = useState<ReplayScenarioMeta[]>([]);
  const [providers, setProviders] = useState<ProviderRegistryResponse | null>(null);
  const [activeReplay, setActiveReplay] = useState<{
    scenarioId: string;
    journeyId: string;
    totalSteps: number;
    currentStep: number;
    steps: ReplayStepResult[];
  } | null>(null);
  const [fullBenchmark, setFullBenchmark] = useState<FullReplayResult | null>(() =>
    loadReplayBenchmark<FullReplayResult>()
  );
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialLoadFailed, setInitialLoadFailed] = useState(false);
  const [themeSetting, setThemeSetting] = useState<AtmosphereThemeSetting>('auto');
  const [fogIntensity, setFogIntensity] = useState<FogIntensity>('moderate');
  const [departurePreview, setDeparturePreview] = useState<string | null>(null);
  const pollingInFlightRef = useRef(false);
  const activeDeparture =
    departurePreview !== null
      ? departurePreview
      : detail?.journey.leg1.scheduled_departure || null;
  const theme =
    themeSetting === 'auto' ? getTimeBasedTheme(activeDeparture) : themeSetting;
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;

  const loadJourneyDetail = useCallback(async (journeyId: string) => {
    try {
      const res = await api.getJourney(journeyId);
      setDetail(res);
      setIsOffline(false);
      saveJourneyOfflineSnapshot(res);
    } catch {
      const cached = loadJourneyOfflineSnapshot(journeyId);
      if (cached) {
        setDetail(cached);
        setIsOffline(true);
      }
    }
  }, []);

  const refreshAll = useCallback(
    async (preferId?: string | null) => {
      try {
        const [h, jList, scList, provRes] = await Promise.all([
          api.getHealth(),
          api.listJourneys(),
          api.getReplayScenarios(),
          api.getProviders().catch(() => null),
        ]);
        setHealth(h);
        setJourneys(jList.journeys);
        setScenarios(scList.scenarios);
        if (provRes) setProviders(provRes);
        setIsOffline(false);

        const targetId =
          preferId ||
          selectedIdRef.current ||
          jList.journeys[0]?.journey.journey_id ||
          null;
        if (targetId) {
          setSelectedId(targetId);
          await loadJourneyDetail(targetId);
        } else {
          setDetail(null);
        }
        setInitialLoading(false);
        setInitialLoadFailed(false);
      } catch {
        setIsOffline(true);
        setInitialLoading(false);
        setInitialLoadFailed(true);
        setErrorMsg('Unable to reach RailMist. Check your connection and cached data.');
        const fallbackId = preferId || selectedIdRef.current || getLastActiveJourneyId();
        if (fallbackId) {
          const cached = loadJourneyOfflineSnapshot(fallbackId);
          if (cached) setDetail(cached);
        }
      }
    },
    [loadJourneyDetail]
  );

  useEffect(() => {
    void refreshAll();
    const handleOnline = () => {
      setIsOffline(false);
      void refreshAll();
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshAll]);

  useEffect(() => {
    if (!detail?.journey.armed || isOffline) return;
    const intervalId = window.setInterval(() => {
      if (pollingInFlightRef.current) return;
      pollingInFlightRef.current = true;
      void refreshAll(detail.journey.journey_id).finally(() => {
        pollingInFlightRef.current = false;
      });
    }, 30_000);
    return () => window.clearInterval(intervalId);
  }, [detail?.journey.armed, detail?.journey.journey_id, isOffline, refreshAll]);

  async function handleSelectJourney(id: string) {
    setSelectedId(id);
    setDeparturePreview(null);
    await loadJourneyDetail(id);
  }

  const handleDeparturePreview = useCallback((departure: string) => {
    setDeparturePreview(departure);
  }, []);

  async function handleCreateJourney(payload: CreateJourneyPayload, armNow = true) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.createJourney(payload);
      if (armNow) {
        await api.armJourney(res.journey.journey_id);
      }
      await refreshAll(res.journey.journey_id);
      setSection(armNow ? 'dashboard' : 'my-journey');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to create journey');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateJourney(
    journeyId: string,
    payload: Parameters<typeof api.updateJourney>[1]
  ) {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.updateJourney(journeyId, payload);
      await refreshAll(journeyId);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to update journey');
    } finally {
      setBusy(false);
    }
  }
  async function handleArm(journeyId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.armJourney(journeyId);
      await refreshAll(journeyId);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to arm journey');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisarm(
    journeyId: string,
    payload: {
      outcome: string;
      caught_original_leg2: boolean | null;
      took_backup_train: string | null;
      notes: string;
    }
  ) {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.disarmJourney(journeyId, payload);
      await refreshAll(journeyId);
      setSection('history');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to disarm journey');
    } finally {
      setBusy(false);
    }
  }

  async function handleIngestUpdate(payload: {
    delayMinutes: number;
    ageMinutes: number;
    leg2DelayMinutes: number;
    source: DataSourceKind;
  }) {
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const now = new Date();
      const obsTime = new Date(now.getTime() - payload.ageMinutes * 60000);
      await api.ingestObservation({
        journey_id: detail.journey.journey_id,
        evaluated_at: now.toISOString(),
        leg1_observation: {
          train_number: detail.journey.leg1.train_number,
          observed_at: obsTime.toISOString(),
          delay_minutes: payload.delayMinutes,
          source: payload.source,
          source_name: 'Manual Simulation Update',
          platform: detail.journey.leg1.platform,
          platform_verified: detail.journey.leg1.platform_verified,
        },
        leg2_observation: {
          train_number: detail.journey.leg2.train_number,
          observed_at: new Date(now.getTime() - 60000).toISOString(),
          delay_minutes: payload.leg2DelayMinutes,
          source: payload.source,
          source_name: 'Manual Simulation Update',
          platform: detail.journey.leg2.platform,
          platform_verified: detail.journey.leg2.platform_verified,
        },
      });
      await refreshAll(detail.journey.journey_id);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Ingest failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartReplay(scenarioId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.startReplay(scenarioId);
      setActiveReplay({
        scenarioId,
        journeyId: res.journey_id,
        totalSteps: res.total_steps,
        currentStep: 0,
        steps: [res.initial_step],
      });
      await refreshAll(res.journey_id);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to start replay');
    } finally {
      setBusy(false);
    }
  }

  async function handleNextStep() {
    if (!activeReplay) return;
    const nextIdx = activeReplay.currentStep + 1;
    if (nextIdx >= activeReplay.totalSteps) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const stepRes = await api.stepReplay(
        activeReplay.journeyId,
        activeReplay.scenarioId,
        nextIdx
      );
      setActiveReplay({
        ...activeReplay,
        currentStep: nextIdx,
        steps: [...activeReplay.steps, stepRes],
      });
      await refreshAll(activeReplay.journeyId);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Replay step failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAllReplay(scenarioId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.runAllReplay(scenarioId);
      setFullBenchmark(res);
      saveReplayBenchmark(res);
      setActiveReplay({
        scenarioId,
        journeyId: res.journey_id,
        totalSteps: res.timeline.length,
        currentStep: res.timeline.length - 1,
        steps: res.timeline,
      });
      await refreshAll(res.journey_id);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Run-all replay failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(profile: TravellerProfile) {
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.updateProfile(detail.journey.journey_id, profile);
      setLang(profile.language);
      await refreshAll(detail.journey.journey_id);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to save profile');
    } finally {
      setBusy(false);
    }
  }

  function handleToggleLang(nextLang: Lang) {
    setLang(nextLang);
    if (detail && !isOffline) {
      void api
        .updateProfile(detail.journey.journey_id, {
          ...detail.journey.traveller,
          language: nextLang,
        })
        .then(() => refreshAll(detail.journey.journey_id))
        .catch((e) => {
          setErrorMsg(
            e instanceof Error ? `Language saved locally (${e.message})` : 'Failed to persist language'
          );
        });
    }
  }

  return (
    <>
      <AtmosphereEngine theme={theme} intensity={fogIntensity} />
      <AppShell
        lang={lang}
        onToggleLang={handleToggleLang}
        activeSection={section}
        onSelectSection={setSection}
        journeys={journeys}
        selectedJourneyId={selectedId}
        onSelectJourney={handleSelectJourney}
        health={health}
        isOffline={isOffline}
        cachedAt={detail?.cached_at || null}
        errorMsg={errorMsg}
        onDismissError={() => setErrorMsg(null)}
        initialLoading={initialLoading}
        initialLoadFailed={initialLoadFailed}
        onRetryInitialLoad={() => void refreshAll(selectedIdRef.current)}
        theme={theme}
        themeSetting={themeSetting}
        fogIntensity={fogIntensity}
        onThemeSettingChange={setThemeSetting}
        onFogIntensityChange={setFogIntensity}
      >
      {section === 'home' && (
        <HomeView
          lang={lang}
          theme={theme}
          intensity={fogIntensity}
          onNavigate={setSection}
        />
      )}
      {section === 'dashboard' && (
        <DashboardView
          lang={lang}
          detail={detail}
          providers={providers}
          scenarios={scenarios}
          activeReplay={activeReplay}
          fullBenchmark={fullBenchmark}
          busy={busy}
          onNavigate={setSection}
          onStartReplay={handleStartReplay}
          onNextStep={handleNextStep}
          onRunAll={handleRunAllReplay}
          onIngestUpdate={handleIngestUpdate}
        />
      )}
      {section === 'my-journey' && (
        <MyJourneyView
          lang={lang}
          journeys={journeys}
          detail={detail}
          busy={busy}
          onSelectJourney={handleSelectJourney}
          onPreviewDeparture={handleDeparturePreview}
          onCreateJourney={handleCreateJourney}
          onUpdateJourney={handleUpdateJourney}
          onArm={handleArm}
          onDisarm={handleDisarm}
        />
      )}
      {section === 'connection-risk' && <ConnectionRiskView lang={lang} detail={detail} />}
      {section === 'alternatives' && (
        <AlternativesView
          lang={lang}
          detail={detail}
          isOffline={isOffline}
          onCandidatesUpdated={async () => {
            if (detail) await refreshAll(detail.journey.journey_id);
          }}
        />
      )}
      {section === 'what-if' && <WhatIfView lang={lang} detail={detail} isOffline={isOffline} />}
      {section === 'fog-intelligence' && (
        <FogIntelligenceView
          lang={lang}
          detail={detail}
          isOffline={isOffline}
          onPlatformUpdated={async () => {
            if (detail) await refreshAll(detail.journey.journey_id);
          }}
        />
      )}
      {section === 'notifications' && (
        <NotificationsView lang={lang} detail={detail} isOffline={isOffline} />
      )}
      {section === 'history' && (
        <JourneyHistoryView lang={lang} fullBenchmark={fullBenchmark} isOffline={isOffline} />
      )}
      {section === 'profile' && (
        <PassengerProfileView
          detail={detail}
          lang={lang}
          busy={busy}
          onSaveProfile={handleSaveProfile}
        />
      )}
      </AppShell>
    </>
  );
}
