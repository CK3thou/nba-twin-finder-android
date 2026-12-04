import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ALL_STAR_NAMES, Metrics, Player, PLAYERS } from './src/data';

type MetricKey = keyof Metrics;
type PresetKey = 'equal' | 'scoring' | 'playmaking' | 'defense' | 'efficiency';
type SavedTwin = {
  id: string;
  subjectName: string;
  twinName: string;
  score: number;
  preset: string;
};
type ScoredPlayer = {
  player: Player;
  score: number;
  closest: { key: MetricKey; diff: number }[];
};

const COLORS = {
  bg: '#0b0b0f',
  surface: '#15151d',
  surface2: '#1d1d28',
  surface3: '#262634',
  line: '#343446',
  text: '#f5f1ea',
  muted: '#a9a9bd',
  faint: '#7f7f95',
  orange: '#ff6b1a',
  gold: '#ffb020',
  green: '#2dd4a6',
  red: '#ff5a5a',
};

const METRICS: { key: MetricKey; short: string; label: string; decimals: number; unit: string }[] = [
  { key: 'ppg', short: 'PPG', label: 'Points per game', decimals: 1, unit: '' },
  { key: 'rpg', short: 'RPG', label: 'Rebounds per game', decimals: 1, unit: '' },
  { key: 'apg', short: 'APG', label: 'Assists per game', decimals: 1, unit: '' },
  { key: 'spg', short: 'SPG', label: 'Steals per game', decimals: 1, unit: '' },
  { key: 'bpg', short: 'BPG', label: 'Blocks per game', decimals: 1, unit: '' },
  { key: 'tov', short: 'TOV', label: 'Turnovers per game', decimals: 1, unit: '' },
  { key: 'fgp', short: 'FG%', label: 'Field goal percentage', decimals: 1, unit: '%' },
  { key: 'tp', short: '3P%', label: 'Three-point percentage', decimals: 1, unit: '%' },
  { key: 'ftp', short: 'FT%', label: 'Free throw percentage', decimals: 1, unit: '%' },
  { key: 'tsp', short: 'TS%', label: 'True shooting percentage', decimals: 1, unit: '%' },
  { key: 'per', short: 'PER', label: 'Player efficiency rating', decimals: 1, unit: '' },
  { key: 'plus', short: '+/-', label: 'Plus / minus', decimals: 1, unit: '' },
  { key: 'usg', short: 'USG%', label: 'Usage percentage', decimals: 1, unit: '%' },
  { key: 'ws', short: 'WS', label: 'Career win shares', decimals: 0, unit: '' },
];

const PRESETS: { key: PresetKey; label: string; detail: string; weights: Partial<Record<MetricKey, number>> }[] = [
  { key: 'equal', label: 'All equal', detail: 'Every stat counts equally.', weights: {} },
  { key: 'scoring', label: 'Scoring', detail: 'Points and efficiency.', weights: { ppg: 3, tsp: 2, per: 2, usg: 1.6, fgp: 1.5 } },
  { key: 'playmaking', label: 'Playmaking', detail: 'Creation and control.', weights: { apg: 3, tov: 1.8, usg: 1.6, ppg: 1.2, per: 1.3 } },
  { key: 'defense', label: 'Defense', detail: 'Stops, boards, impact.', weights: { spg: 3, bpg: 3, rpg: 2, plus: 2, ws: 1.5 } },
  { key: 'efficiency', label: 'Efficiency', detail: 'Shooting percentages.', weights: { tsp: 3, fgp: 2.5, tp: 2.5, ftp: 2, per: 2 } },
];

const ERAS = [
  { key: 'All', label: 'All eras' },
  { key: '60s-80s', label: '60s–80s' },
  { key: '90s', label: '90s' },
  { key: '00s', label: '00s' },
  { key: '10s-20s', label: '10s–20s' },
];
const POSITIONS = ['All', 'Guard', 'Forward', 'Center'] as const;
const STORAGE_KEY = 'nba-twin-finder:saved-twins';
const DEFAULT_METRICS: Metrics = {
  ppg: 20, rpg: 6, apg: 5, spg: 1.2, bpg: 1, tov: 2.5, fgp: 46, tp: 34,
  ftp: 78, tsp: 56, per: 20, plus: 3, usg: 24, ws: 100,
};

function getStats() {
  const stats = {} as Record<MetricKey, { mean: number; sd: number }>;
  METRICS.forEach(({ key }) => {
    const values = PLAYERS.map((player) => player.m[key]);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
    stats[key] = { mean, sd };
  });
  return stats;
}

const STATS = getStats();
const initials = (name: string) => name.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const positionGroup = (position: string): Player['posGroup'] =>
  position === 'C' ? 'Center' : position === 'PF' || position === 'SF' ? 'Forward' : 'Guard';

function isSavedTwin(value: unknown): value is SavedTwin {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' && typeof record.subjectName === 'string' &&
    typeof record.twinName === 'string' && typeof record.score === 'number' &&
    typeof record.preset === 'string';
}

function scorePlayers(
  subject: Metrics,
  weights: Partial<Record<MetricKey, number>>,
  era: string,
  position: string,
  selectedName: string | null,
  allStarsOnly: boolean,
  count: number,
): ScoredPlayer[] {
  const pool = PLAYERS.filter((player) =>
    player.name !== selectedName &&
    (era === 'All' || player.era === era) &&
    (position === 'All' || player.posGroup === position) &&
    (!allStarsOnly || ALL_STAR_NAMES.has(player.name)),
  );
  const matches = pool.map((player) => {
    let weightedDistance = 0;
    let totalWeight = 0;
    const distances = METRICS.map(({ key }) => {
      const weight = weights[key] || 1;
      const difference = (subject[key] - player.m[key]) / STATS[key].sd;
      weightedDistance += weight * difference * difference;
      totalWeight += weight;
      return { key, diff: subject[key] - player.m[key], distance: Math.abs(difference) };
    });
    const rms = Math.sqrt(weightedDistance / totalWeight);
    const score = Math.max(8, Math.min(98, 100 * Math.exp(-rms * 0.42)));
    const closest = [...distances].sort((a, b) => a.distance - b.distance).slice(0, 3);
    return { player, score, closest: closest.map(({ key, diff }) => ({ key, diff })) };
  });
  return matches.sort((a, b) => b.score - a.score).slice(0, count);
}

function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function PlayerCard({
  player,
  onPress,
  selected,
}: {
  player: Player;
  onPress: () => void;
  selected?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.playerRow, selected && styles.playerSelected]}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(player.name)}</Text>
      </View>
      <View style={styles.playerIdentity}>
        <Text style={styles.playerName}>{player.name}</Text>
        <Text style={styles.mutedText}>{player.pos} · {player.eraLabel} · {player.years}</Text>
      </View>
      {selected ? <Text style={styles.selectedCheck}>✓</Text> : null}
    </Pressable>
  );
}

export default function App() {
  const [mode, setMode] = useState<'pick' | 'build'>('pick');
  const [selected, setSelected] = useState<Player>(PLAYERS[1]);
  const [search, setSearch] = useState('');
  const [browseSearch, setBrowseSearch] = useState('');
  const [customName, setCustomName] = useState('Your Prospect');
  const [customPosition, setCustomPosition] = useState('SF');
  const [custom, setCustom] = useState<Metrics>(DEFAULT_METRICS);
  const [preset, setPreset] = useState<PresetKey>('equal');
  const [era, setEra] = useState('All');
  const [position, setPosition] = useState<(typeof POSITIONS)[number]>('All');
  const [allStarsOnly, setAllStarsOnly] = useState(false);
  const [resultCount, setResultCount] = useState<5 | 10>(5);
  const [showArchive, setShowArchive] = useState(false);
  const [saved, setSaved] = useState<SavedTwin[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const resultsY = useRef(0);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then((value) => {
      if (!active || value === null) return;
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed) || !parsed.every(isSavedTwin)) {
        throw new Error('Saved matches have invalid data. Clear app storage to reset them.');
      }
      setSaved(parsed);
    }).catch((error: unknown) => {
      if (active) setStorageError(error instanceof Error ? error.message : String(error));
    });
    return () => { active = false; };
  }, []);

  const activePreset = PRESETS.find((item) => item.key === preset) ?? PRESETS[0];
  const subject = mode === 'pick' ? selected.m : custom;
  const subjectName = mode === 'pick' ? selected.name : customName.trim() || 'Your Prospect';
  const subjectPosition = mode === 'pick' ? selected.pos : customPosition;
  const results = useMemo(
    () => scorePlayers(subject, activePreset.weights, era, position, mode === 'pick' ? selected.name : null, allStarsOnly, resultCount),
    [subject, activePreset, era, position, mode, selected.name, allStarsOnly, resultCount],
  );
  const searchResults = useMemo(() => PLAYERS.filter((player) =>
    (search.trim() === '' || `${player.name} ${player.pos}`.toLowerCase().includes(search.trim().toLowerCase())) &&
    (era === 'All' || player.era === era) &&
    (position === 'All' || player.posGroup === position) &&
    (!allStarsOnly || ALL_STAR_NAMES.has(player.name)),
  ).slice(0, 7), [search, era, position, allStarsOnly]);
  const archivePlayers = useMemo(() => PLAYERS.filter((player) =>
    (browseSearch.trim() === '' || `${player.name} ${player.pos}`.toLowerCase().includes(browseSearch.trim().toLowerCase())) &&
    (era === 'All' || player.era === era) &&
    (position === 'All' || player.posGroup === position) &&
    (!allStarsOnly || ALL_STAR_NAMES.has(player.name)),
  ), [browseSearch, era, position, allStarsOnly]);

  const persistSaved = async (next: SavedTwin[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSaved(next);
      setStorageError(null);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : String(error));
    }
  };

  const saveTopMatch = () => {
    const top = results[0];
    if (!top) return;
    const id = `${subjectName}-${top.player.name}-${preset}`;
    if (saved.some((record) => record.id === id)) {
      Alert.alert('Already saved', 'This match is already in your saved list.');
      return;
    }
    void persistSaved([{ id, subjectName, twinName: top.player.name, score: top.score, preset: activePreset.label }, ...saved]);
  };

  const choosePlayer = (player: Player) => {
    setSelected(player);
    setMode('pick');
    setSearch('');
    Keyboard.dismiss();
  };

  const chooseRandom = () => {
    const pool = PLAYERS.filter((player) =>
      (era === 'All' || player.era === era) &&
      (position === 'All' || player.posGroup === position) &&
      (!allStarsOnly || ALL_STAR_NAMES.has(player.name)),
    );
    if (pool.length === 0) {
      Alert.alert('No players found', 'There are no players in the selected filter combination.');
      return;
    }
    choosePlayer(pool[Math.floor(Math.random() * pool.length)]);
  };

  const updateMetric = (key: MetricKey, text: string) => {
    if (text === '') {
      setCustom((current) => ({ ...current, [key]: 0 }));
      return;
    }
    const parsed = Number(text);
    if (Number.isFinite(parsed)) setCustom((current) => ({ ...current, [key]: parsed }));
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <View style={styles.ball}><Text style={styles.ballText}>🏀</Text></View>
            <View>
              <Text style={styles.brand}>NBA TWIN FINDER</Text>
              <Text style={styles.brandSub}>SCOUTING LAB · 14-METRIC MATCH</Text>
            </View>
          </View>

          <View style={styles.hero}>
            <Text style={styles.eyebrow}>🏆  FIND YOUR STATISTICAL TWIN</Text>
            <Text style={styles.heroTitle}>Find your closest match in NBA history.</Text>
            <Text style={styles.heroBody}>
              Pick a player or build your own profile. Compare 14 stats against the full archive — all on your phone.
            </Text>
            <View style={styles.heroTags}>
              <Text style={styles.heroTag}>354 PLAYERS</Text>
              <Text style={styles.heroTag}>14 METRICS</Text>
              <Text style={styles.heroTag}>WORKS OFFLINE</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.modeTabs}>
              <Pressable onPress={() => setMode('pick')} style={[styles.modeTab, mode === 'pick' && styles.modeTabActive]}>
                <Text style={[styles.modeTabText, mode === 'pick' && styles.modeTabTextActive]}>Pick a player</Text>
              </Pressable>
              <Pressable onPress={() => setMode('build')} style={[styles.modeTab, mode === 'build' && styles.modeTabActive]}>
                <Text style={[styles.modeTabText, mode === 'build' && styles.modeTabTextActive]}>Build your own</Text>
              </Pressable>
            </View>

            {mode === 'pick' ? (
              <View style={styles.block}>
                <Text style={styles.label}>SEARCH THE ARCHIVE</Text>
                <TextInput
                  accessibilityLabel="Search NBA player archive"
                  placeholder="Try Jordan, Curry, Jokić…"
                  placeholderTextColor={COLORS.faint}
                  value={search}
                  onChangeText={setSearch}
                  style={styles.searchInput}
                  autoCapitalize="words"
                  returnKeyType="search"
                />
                {search.trim() !== '' ? (
                  <View style={styles.searchResults}>
                    {searchResults.length > 0
                      ? searchResults.map((player) => (
                        <PlayerCard key={player.name} player={player} selected={selected.name === player.name} onPress={() => choosePlayer(player)} />
                      ))
                      : <Text style={styles.emptyText}>No players match these filters.</Text>}
                  </View>
                ) : null}
                <View style={styles.selectedCard}>
                  <View style={styles.avatarLarge}><Text style={styles.avatarLargeText}>{initials(selected.name)}</Text></View>
                  <View style={styles.playerIdentity}>
                    <Text style={styles.selectedName}>{selected.name}</Text>
                    <Text style={styles.mutedText}>{selected.pos} · {selected.eraLabel}</Text>
                    <Text style={styles.tagline}>{selected.tagline}</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.block}>
                <Text style={styles.label}>CUSTOM PLAYER</Text>
                <TextInput
                  accessibilityLabel="Custom player name"
                  value={customName}
                  onChangeText={setCustomName}
                  placeholder="Player name"
                  placeholderTextColor={COLORS.faint}
                  style={styles.textInput}
                  maxLength={40}
                />
                <Text style={[styles.label, styles.spacedLabel]}>POSITION</Text>
                <View style={styles.chipWrap}>
                  {['PG', 'SG', 'SF', 'PF', 'C'].map((value) => (
                    <Chip key={value} label={value} active={customPosition === value} onPress={() => setCustomPosition(value)} />
                  ))}
                </View>
                <Text style={[styles.label, styles.spacedLabel]}>PLAYER STATS · TAP A VALUE TO EDIT</Text>
                <View style={styles.metricGrid}>
                  {METRICS.map((metric) => (
                    <View key={metric.key} style={styles.metricInputCell}>
                      <Text style={styles.metricLabel}>{metric.short}</Text>
                      <TextInput
                        accessibilityLabel={metric.label}
                        value={String(custom[metric.key])}
                        onChangeText={(text) => updateMetric(metric.key, text)}
                        keyboardType="decimal-pad"
                        selectTextOnFocus
                        style={styles.metricInput}
                      />
                    </View>
                  ))}
                </View>
              </View>
            )}

            <Pressable style={styles.secondaryButton} onPress={chooseRandom}>
              <Text style={styles.secondaryButtonText}>↻  Random player</Text>
            </Pressable>
            <Pressable
              style={styles.primaryButton}
              onPress={() => {
                Keyboard.dismiss();
                scrollRef.current?.scrollTo({ y: resultsY.current, animated: true });
              }}
            >
              <Text style={styles.primaryButtonText}>FIND MY TWIN  →</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <SectionTitle title="Match settings" detail="Adjust how your twin is calculated." />
            <Text style={styles.label}>IMPORTANCE</Text>
            <View style={styles.presetGrid}>
              {PRESETS.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => setPreset(item.key)}
                  style={[styles.presetCard, preset === item.key && styles.presetCardActive]}
                >
                  <Text style={[styles.presetTitle, preset === item.key && styles.orangeText]}>{item.label}</Text>
                  <Text style={styles.presetDetail}>{item.detail}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.label, styles.spacedLabel]}>ERA</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
              {ERAS.map((item) => <Chip key={item.key} label={item.label} active={era === item.key} onPress={() => setEra(item.key)} />)}
            </ScrollView>

            <Text style={[styles.label, styles.spacedLabel]}>POSITION</Text>
            <View style={styles.chipWrap}>
              {POSITIONS.map((item) => <Chip key={item} label={item === 'All' ? 'All positions' : item} active={position === item} onPress={() => setPosition(item)} />)}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={styles.switchTitle}>★  All-Stars only</Text>
                <Text style={styles.presetDetail}>Limit matches to the All-Star shortlist.</Text>
              </View>
              <Switch
                value={allStarsOnly}
                onValueChange={setAllStarsOnly}
                trackColor={{ false: COLORS.surface3, true: COLORS.orange }}
                thumbColor={COLORS.text}
              />
            </View>

            <Text style={[styles.label, styles.spacedLabel]}>RESULTS</Text>
            <View style={styles.chipWrap}>
              {[5, 10].map((count) => (
                <Chip key={count} label={`Top ${count}`} active={resultCount === count} onPress={() => setResultCount(count as 5 | 10)} />
              ))}
            </View>
          </View>

          <View style={styles.subjectCard}>
            <Text style={styles.subjectEyebrow}>YOUR SUBJECT</Text>
            <Text style={styles.subjectName}>{subjectName}</Text>
            <Text style={styles.mutedText}>{subjectPosition} · {mode === 'pick' ? `${selected.eraLabel} · ${selected.years}` : 'Custom player profile'}</Text>
            <View style={styles.subjectStats}>
              {(['ppg', 'apg', 'per'] as MetricKey[]).map((key) => (
                <View key={key} style={styles.subjectStat}>
                  <Text style={styles.statLabel}>{METRICS.find((item) => item.key === key)?.short}</Text>
                  <Text style={styles.statValue}>{subject[key].toFixed(1)}</Text>
                </View>
              ))}
            </View>
          </View>

          <View
            style={styles.card}
            onLayout={(event) => {
              resultsY.current = event.nativeEvent.layout.y;
            }}
          >
            <View style={styles.resultsHeading}>
              <SectionTitle title="Closest twins" detail={`${results.length} matches · ${activePreset.label}`} />
              {results.length > 0 ? <Pressable onPress={saveTopMatch}><Text style={styles.saveButton}>＋ SAVE TOP</Text></Pressable> : null}
            </View>
            {results.length > 0 ? results.map((result, index) => (
              <View key={result.player.name} style={styles.resultCard}>
                <View style={styles.resultTopLine}>
                  <View style={styles.rankBadge}><Text style={styles.rankText}>#{index + 1}</Text></View>
                  <View style={styles.playerIdentity}>
                    <Text style={styles.resultName}>{result.player.name}</Text>
                    <Text style={styles.mutedText}>{result.player.pos} · {result.player.eraLabel}</Text>
                  </View>
                  <View style={styles.scoreBadge}>
                    <Text style={styles.scoreNumber}>{result.score.toFixed(1)}%</Text>
                    <Text style={styles.scoreCaption}>SIMILARITY</Text>
                  </View>
                </View>
                <Text style={styles.resultTagline}>{result.player.tagline}</Text>
                <View style={styles.matchingStats}>
                  {result.closest.map(({ key, diff }) => (
                    <Text key={key} style={styles.matchingStat}>
                      {METRICS.find((metric) => metric.key === key)?.short} {diff > 0 ? '+' : ''}{diff.toFixed(1)}
                    </Text>
                  ))}
                </View>
              </View>
            )) : (
              <Text style={styles.emptyText}>No players fit these filters. Try another era or position.</Text>
            )}
            <Text style={styles.methodNote}>Z-score normalized across the complete archive. Similarity is a statistical comparison, not a scouting prediction.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.archiveHeading}>
              <View style={styles.flex}>
                <SectionTitle title="Player archive" detail={`${archivePlayers.length} players match the current filters.`} />
              </View>
              <Pressable onPress={() => setShowArchive((value) => !value)}>
                <Text style={styles.saveButton}>{showArchive ? 'HIDE' : 'BROWSE'}</Text>
              </Pressable>
            </View>
            {showArchive ? (
              <View>
                <TextInput
                  accessibilityLabel="Filter player archive"
                  placeholder="Filter players by name or position"
                  placeholderTextColor={COLORS.faint}
                  value={browseSearch}
                  onChangeText={setBrowseSearch}
                  style={styles.searchInput}
                />
                <View style={styles.archiveList}>
                  {archivePlayers.map((player) => (
                    <PlayerCard key={player.name} player={player} selected={selected.name === player.name && mode === 'pick'} onPress={() => choosePlayer(player)} />
                  ))}
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <SectionTitle title="Saved matches" detail="Stored on this device." />
            {storageError ? <Text style={styles.errorText}>Storage error: {storageError}</Text> : null}
            {saved.length === 0 ? <Text style={styles.emptyText}>Save a top match to keep it here.</Text> : saved.map((item) => (
              <View key={item.id} style={styles.savedRow}>
                <View style={styles.playerIdentity}>
                  <Text style={styles.playerName}>{item.subjectName} → {item.twinName}</Text>
                  <Text style={styles.mutedText}>{item.score.toFixed(1)}% · {item.preset}</Text>
                </View>
                <Pressable
                  accessibilityLabel={`Remove saved match for ${item.subjectName}`}
                  onPress={() => void persistSaved(saved.filter((record) => record.id !== item.id))}
                  style={styles.removeButton}
                >
                  <Text style={styles.removeText}>REMOVE</Text>
                </Pressable>
              </View>
            ))}
          </View>

          <Text style={styles.footer}>NBA TWIN FINDER · MATCHING 354 PLAYERS ACROSS 14 METRICS</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  ball: { width: 42, height: 42, borderRadius: 22, backgroundColor: COLORS.orange, alignItems: 'center', justifyContent: 'center' },
  ballText: { fontSize: 23 },
  brand: { color: COLORS.text, fontSize: 17, fontWeight: '900', letterSpacing: 0.8 },
  brandSub: { color: COLORS.muted, fontSize: 9, fontWeight: '700', letterSpacing: 1.2, marginTop: 3 },
  hero: { padding: 21, borderRadius: 24, backgroundColor: '#19151a', borderWidth: 1, borderColor: '#473023', marginBottom: 16 },
  eyebrow: { color: '#ffc28d', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  heroTitle: { color: COLORS.text, fontSize: 31, fontWeight: '900', lineHeight: 36, marginTop: 13, maxWidth: 330 },
  heroBody: { color: COLORS.muted, fontSize: 14, lineHeight: 21, marginTop: 10 },
  heroTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 16 },
  heroTag: { color: COLORS.text, fontSize: 9, fontWeight: '800', letterSpacing: 0.7, backgroundColor: '#ffffff12', borderColor: '#ffffff20', borderWidth: 1, borderRadius: 30, paddingHorizontal: 10, paddingVertical: 6 },
  card: { backgroundColor: COLORS.surface, borderRadius: 20, borderColor: '#292936', borderWidth: 1, padding: 16, marginBottom: 14 },
  modeTabs: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: COLORS.bg },
  modeTab: { flex: 1, paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
  modeTabActive: { backgroundColor: COLORS.orange },
  modeTabText: { color: COLORS.muted, fontWeight: '700', fontSize: 13 },
  modeTabTextActive: { color: '#fff' },
  block: { marginTop: 19 },
  label: { color: COLORS.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 8 },
  spacedLabel: { marginTop: 19 },
  searchInput: { backgroundColor: COLORS.bg, borderColor: COLORS.line, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 12, color: COLORS.text, fontSize: 15 },
  textInput: { backgroundColor: COLORS.bg, borderColor: COLORS.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: COLORS.text, fontSize: 15 },
  searchResults: { backgroundColor: COLORS.surface2, borderRadius: 12, marginTop: 8, paddingHorizontal: 10 },
  playerRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#ffffff0d' },
  playerSelected: { backgroundColor: '#ff6b1a15' },
  avatar: { width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.surface3, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#ffb887', fontSize: 12, fontWeight: '900' },
  playerIdentity: { flex: 1 },
  playerName: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  mutedText: { color: COLORS.muted, fontSize: 11, marginTop: 3 },
  selectedCheck: { color: COLORS.orange, fontSize: 18, fontWeight: '900', paddingHorizontal: 8 },
  selectedCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 13, borderRadius: 15, backgroundColor: '#101017', borderColor: COLORS.line, borderWidth: 1, marginTop: 12 },
  avatarLarge: { width: 58, height: 58, borderRadius: 17, backgroundColor: COLORS.orange, alignItems: 'center', justifyContent: 'center' },
  avatarLargeText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  selectedName: { color: COLORS.text, fontSize: 17, fontWeight: '900' },
  tagline: { color: COLORS.text, fontSize: 11, marginTop: 6, lineHeight: 15 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  horizontalChips: { gap: 8, paddingRight: 4 },
  chip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 30, borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#101017' },
  chipActive: { backgroundColor: '#ff6b1a24', borderColor: COLORS.orange },
  chipText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#ffc28d' },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  metricInputCell: { width: '31%', minWidth: 76 },
  metricLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '800', marginBottom: 5 },
  metricInput: { backgroundColor: COLORS.bg, borderColor: COLORS.line, borderWidth: 1, borderRadius: 10, color: COLORS.text, paddingHorizontal: 9, paddingVertical: 9, fontSize: 13 },
  secondaryButton: { alignItems: 'center', backgroundColor: '#101017', borderColor: COLORS.line, borderWidth: 1, borderRadius: 13, paddingVertical: 13, marginTop: 18 },
  secondaryButtonText: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  primaryButton: { alignItems: 'center', backgroundColor: COLORS.orange, borderRadius: 13, paddingVertical: 15, marginTop: 10 },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '900', letterSpacing: 0.8 },
  sectionHeading: { marginBottom: 15 },
  sectionTitle: { color: COLORS.text, fontSize: 20, fontWeight: '900' },
  sectionDetail: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetCard: { width: '48%', minHeight: 66, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, padding: 10, backgroundColor: COLORS.bg },
  presetCardActive: { borderColor: COLORS.orange, backgroundColor: '#ff6b1a15' },
  presetTitle: { color: COLORS.text, fontWeight: '800', fontSize: 12 },
  presetDetail: { color: COLORS.muted, fontSize: 10, lineHeight: 14, marginTop: 5 },
  orangeText: { color: '#ffb887' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: COLORS.line, marginTop: 18, paddingTop: 15 },
  switchCopy: { flex: 1, paddingRight: 8 },
  switchTitle: { color: COLORS.text, fontWeight: '800', fontSize: 13 },
  subjectCard: { borderRadius: 19, padding: 17, borderWidth: 1, borderColor: '#63391f', backgroundColor: '#211711', marginBottom: 14 },
  subjectEyebrow: { color: '#ffb887', fontSize: 10, fontWeight: '900', letterSpacing: 1.3 },
  subjectName: { color: COLORS.text, fontSize: 23, fontWeight: '900', marginTop: 6 },
  subjectStats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  subjectStat: { flex: 1, alignItems: 'center', borderRadius: 11, backgroundColor: '#00000035', paddingVertical: 10 },
  statLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  statValue: { color: COLORS.text, fontSize: 19, fontWeight: '900', marginTop: 3 },
  resultsHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveButton: { color: '#ffb887', fontSize: 10, fontWeight: '900', letterSpacing: 0.7, padding: 7 },
  resultCard: { borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.bg, padding: 12, marginBottom: 9 },
  resultTopLine: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  rankBadge: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#ff6b1a25', alignItems: 'center', justifyContent: 'center' },
  rankText: { color: '#ffb887', fontSize: 12, fontWeight: '900' },
  resultName: { color: COLORS.text, fontSize: 14, fontWeight: '900' },
  scoreBadge: { alignItems: 'flex-end' },
  scoreNumber: { color: COLORS.green, fontSize: 16, fontWeight: '900' },
  scoreCaption: { color: COLORS.faint, fontSize: 8, fontWeight: '800', letterSpacing: 0.5 },
  resultTagline: { color: COLORS.muted, fontSize: 11, marginTop: 10 },
  matchingStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  matchingStat: { color: '#ffcfad', backgroundColor: '#ff6b1a1b', overflow: 'hidden', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: '800' },
  methodNote: { color: COLORS.faint, fontSize: 10, lineHeight: 15, marginTop: 5 },
  emptyText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, paddingVertical: 10 },
  archiveHeading: { flexDirection: 'row', alignItems: 'flex-start' },
  archiveList: { marginTop: 8 },
  savedRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: COLORS.line, paddingVertical: 11 },
  removeButton: { paddingHorizontal: 8, paddingVertical: 7 },
  removeText: { color: COLORS.red, fontSize: 9, fontWeight: '900' },
  errorText: { color: COLORS.red, fontSize: 11, lineHeight: 16, marginBottom: 8 },
  footer: { color: COLORS.faint, fontSize: 9, fontWeight: '700', textAlign: 'center', letterSpacing: 0.7, paddingVertical: 13 },
});
