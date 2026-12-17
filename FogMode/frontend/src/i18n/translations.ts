export type Lang = 'en' | 'hi';

export type NavSection =
  | 'dashboard'
  | 'my-journey'
  | 'connection-risk'
  | 'alternatives'
  | 'what-if'
  | 'fog-intelligence'
  | 'notifications'
  | 'history'
  | 'profile';

export const NAV_LABELS: Record<Lang, Record<NavSection, string>> = {
  en: {
    dashboard: 'Dashboard',
    'my-journey': 'My Journey',
    'connection-risk': 'Connection Risk',
    alternatives: 'Alternative Trains',
    'what-if': 'What-If Simulator',
    'fog-intelligence': 'Fog Intelligence',
    notifications: 'Notifications',
    history: 'Journey History',
    profile: 'Passenger Profile',
  },
  hi: {
    dashboard: 'डैशबोर्ड',
    'my-journey': 'मेरी यात्रा',
    'connection-risk': 'कनेक्शन जोखिम',
    alternatives: 'वैकल्पिक ट्रेनें',
    'what-if': 'क्या-होगा सिम्युलेटर',
    'fog-intelligence': 'कोहरा इंटेलिजेंस',
    notifications: 'सूचनाएं',
    history: 'यात्रा इतिहास',
    profile: 'यात्री प्रोफ़ाइल',
  },
};

export const UI_COPY: Record<Lang, Record<string, string>> = {
  en: {
    tagline: "Don't track the train. Protect the connection.",
    appTitle: 'DHUNDH · FOG MODE',
    whyWeThinkSo: 'Why we think so',
    recommendedAction: 'Recommended action',
    recentNotifications: 'Recent notifications',
    replayPrompt: 'Replay a fog night',
    offlineBanner: 'Offline mode — showing last cached journey snapshot (Stale)',
    localModeBanner: 'Local Emulator Runtime · Not connected to live railway feed or live AWS',
    noJourneyTitle: 'No active journey selected',
    noJourneyBody:
      'Create a two-train journey in My Journey or launch Ananya’s Winter Fog Replay below to watch the risk engine in action.',
    armMonitoring: 'Arm monitoring',
    disarmJourney: 'End & log journey',
    missRiskLabel: 'risk of missing connection',
    bufferLabel: 'Scheduled buffer',
    transferLabel: 'Estimated transfer',
    cutoffLabel: 'Boarding cutoff',
    catchProb: 'catch probability',
    waitTime: 'Expected wait',
    arrivalTime: 'Expected arrival',
    replayTitle: 'Fog-Night Replay Mode',
    replaySimBadge: 'SIMULATION · NOT LIVE RAIL FEED',
    replaySubtitle:
      'Replays scripted winter fog nights through the real ingest -> 2,000-trial risk engine -> EventBridge -> SNS pipeline.',
    advanceStep: 'Advance Next Update ->',
    replayComplete: 'Replay Complete',
    activeJourneyLabel: 'Active Journey:',
    createJourneyBtn: 'Create Journey',
    fullRiskBreakdown: 'Full Risk Breakdown ->',
    allAlternatives: 'All Alternatives ->',
    allAlerts: 'All Alerts',
    fogSeverityLabel: 'Fog Severity',
    expectedArrivalLeg1: 'Leg 1 Expected Arrival',
    leg2Departure: 'Leg 2 Departure',
    remainingMargin: 'Remaining Margin (p50)',
    journeySummary: 'Journey Summary',
    connectionRiskTitle: 'Connection Risk Engine',
    alternativesTitle: 'Smart Alternative Trains',
    whatIfTitle: 'What-If Journey Simulator',
    fogIntelTitle: 'Corridor Fog Intelligence',
    notificationsTitle: 'SNS Alert Log & Deduplication Guard',
    historyTitle: 'Completed Journey History',
    profileTitle: 'Passenger & Accessibility Profile',
  },
  hi: {
    tagline: 'ट्रेन नहीं, अपना कनेक्शन सुरक्षित रखें।',
    appTitle: 'धुंध · फ़ॉग मोड',
    whyWeThinkSo: 'हम ऐसा क्यों मान रहे हैं',
    recommendedAction: 'सुझावित कदम',
    recentNotifications: 'हाल की सूचनाएं',
    replayPrompt: 'कोहरे की रात रीप्ले करें',
    offlineBanner: 'ऑफ़लाइन मोड — अंतिम सहेजा गया डेटा दिखाया जा रहा है (पुराना/स्टेल)',
    localModeBanner: 'लोकल एम्युलेटर रनटाइम · लाइव रेलवे फ़ीड या लाइव AWS से जुड़ा नहीं है',
    noJourneyTitle: 'कोई सक्रिय यात्रा चयनित नहीं है',
    noJourneyBody:
      'मेरी यात्रा में दो ट्रेनों की यात्रा दर्ज करें या नीचे अनन्या का विंटर फ़ॉग रीप्ले चलाकर जोखिम इंजन देखें।',
    armMonitoring: 'निगरानी शुरू करें',
    disarmJourney: 'यात्रा समाप्त करें',
    missRiskLabel: 'कनेक्शन छूटने का जोखिम',
    bufferLabel: 'निर्धारित बफ़र',
    transferLabel: 'अनुमानित प्लेटफ़ॉर्म समय',
    cutoffLabel: 'बोर्डिंग कटऑफ़',
    catchProb: 'पकड़ने की संभावना',
    waitTime: 'प्रतीक्षा समय',
    arrivalTime: 'अनुमानित आगमन',
    replayTitle: 'कोहरा-रात रीप्ले मोड',
    replaySimBadge: 'सिमुलेशन · लाइव रेलवे फ़ीड नहीं',
    replaySubtitle:
      'वास्तविक इनजेस्ट -> 2,000-ट्रायल जोखिम इंजन -> EventBridge -> SNS पाइपलाइन के माध्यम से स्क्रिप्टेड कोहरे की रातें चलाता है।',
    advanceStep: 'अगला अपडेट चलाएं ->',
    replayComplete: 'रीप्ले पूर्ण',
    activeJourneyLabel: 'सक्रिय यात्रा:',
    createJourneyBtn: 'नई यात्रा बनाएं',
    fullRiskBreakdown: 'पूरा जोखिम विश्लेषण ->',
    allAlternatives: 'सभी विकल्प ->',
    allAlerts: 'सभी अलर्ट',
    fogSeverityLabel: 'कोहरे की तीव्रता',
    expectedArrivalLeg1: 'लेग 1 अनुमानित आगमन',
    leg2Departure: 'लेग 2 प्रस्थान',
    remainingMargin: 'शेष मार्जिन (p50)',
    journeySummary: 'यात्रा सारांश',
    connectionRiskTitle: 'कनेक्शन जोखिम इंजन',
    alternativesTitle: 'स्मार्ट वैकल्पिक ट्रेनें',
    whatIfTitle: 'क्या-होगा यात्रा सिम्युलेटर',
    fogIntelTitle: 'कॉरिडोर कोहरा इंटेलिजेंस',
    notificationsTitle: 'SNS अलर्ट लॉग और डुप्लिकेट सुरक्षा',
    historyTitle: 'पूर्ण यात्रा इतिहास',
    profileTitle: 'यात्री और सुगम्यता प्रोफ़ाइल',
  },
};
