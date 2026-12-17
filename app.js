'use strict';

/* =========================================================
   CONFIGURAÇÃO PÚBLICA DO SUPABASE
   Substitua apenas os dois valores abaixo pelos do seu painel.
   NUNCA coloque service_role / secret nem chaves TMDb/OMDb aqui.
   ========================================================= */
const SUPABASE_CONFIG = {
  url: 'https://cbcgiezlbyqjijkrzwir.supabase.co',
  anonKey: 'sb_publishable_RSE2AHw7dvxQQTDP2bkujQ_-aGvDA4P',
};

const STORAGE_KEYS = {
  theme: 'caderno_cinema_theme',
  viewMode: 'caderno_cinema_view',
  session: 'caderno_cinema_session',
};

const TECHNICAL_CRITERIA = [
  {
    index: 1,
    key: 'script',
    scoreField: 'score_script',
    notesField: 'notes_script',
    scoreInputId: 'scoreScript',
    notesInputId: 'notesScript',
    label: 'Roteiro',
    guide: 'Estrutura, ideias, diálogos, final. Por que essa nota?',
  },
  {
    index: 2,
    key: 'direction',
    scoreField: 'score_direction',
    notesField: 'notes_direction',
    scoreInputId: 'scoreDirection',
    notesInputId: 'notesDirection',
    label: 'Direção',
    guide: 'Condução da história, ritmo, escolhas criativas.',
  },
  {
    index: 3,
    key: 'acting',
    scoreField: 'score_acting',
    notesField: 'notes_acting',
    scoreInputId: 'scoreActing',
    notesInputId: 'notesActing',
    label: 'Atuação',
    guide: 'Elenco, destaques e, nas animações, a dublagem brasileira.',
  },
  {
    index: 4,
    key: 'cinematography',
    scoreField: 'score_cinematography',
    notesField: 'notes_cinematography',
    scoreInputId: 'scoreCinematography',
    notesInputId: 'notesCinematography',
    label: 'Fotografia',
    guide: 'Enquadramentos, luz, cores, efeitos visuais.',
  },
  {
    index: 5,
    key: 'sound',
    scoreField: 'score_sound',
    notesField: 'notes_sound',
    scoreInputId: 'scoreSound',
    notesInputId: 'notesSound',
    label: 'Som & Atmosfera',
    guide: 'Trilha sonora, efeitos sonoros, ambientação.',
  },
];

/* Estado em memória (chaves de API de filmes NUNCA vão para localStorage) */
const state = {
  movies: [],
  filteredMovies: [],
  selectedMovieId: null,
  session: null,
  settings: {
    tmdb_api_key: '',
    omdb_api_key: '',
    preferred_api: 'tmdb',
  },
  viewMode: 'grid',
  theme: 'dark',
  searchQuery: '',
  scoreFilter: 'all',
  sortBy: 'watched_desc',
  formInitialSnapshot: '',
  confirmResolver: null,
  loading: false,
};

const ptNumberFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

/* -------------------- Utilitários -------------------- */
function $(id) {
  return document.getElementById(id);
}

function isSupabaseConfigured() {
  const url = String(SUPABASE_CONFIG.url || '').trim();
  const key = String(SUPABASE_CONFIG.anonKey || '').trim();
  return (
    /^https:\/\/.+/i.test(url) &&
    !url.includes('COLE_AQUI') &&
    key.length > 20 &&
    !key.includes('COLE_AQUI')
  );
}

function getBaseUrl() {
  return String(SUPABASE_CONFIG.url || '').trim().replace(/\/+$/, '');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeSearch(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isSafeHttpUrl(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function formatScore(value) {
  return ptNumberFormatter.format(round2(value));
}

function sanitizeImdbId(raw) {
  const value = String(raw || '').trim();
  return /^tt\d+$/.test(value) ? value : '';
}

function parseOptionalImdbRating(raw) {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (text === '') return { ok: true, value: null };
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(text)) {
    return { ok: false, error: 'Nota no IMDb inválida. Use um valor entre 0 e 10 (ex.: 7,8 ou 7.8).' };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0 || num > 10) {
    return { ok: false, error: 'A nota no IMDb deve ficar entre 0 e 10.' };
  }
  return { ok: true, value: Math.round(num * 10) / 10 };
}

function formatImdbRating(value) {
  if (value === null || value === undefined || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(num);
}

function parseDecimalInput(raw, max, label) {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (text === '') return { ok: true, value: 0 };
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(text)) {
    return { ok: false, error: `Valor inválido em "${label}". Use números como 0,8 ou 0.8.` };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0 || num > max) {
    return { ok: false, error: `"${label}" deve ficar entre 0 e ${max}.` };
  }
  return { ok: true, value: round2(num) };
}

function formatDateBR(isoDate) {
  const s = String(isoDate || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function sanitizeFilename(title, year) {
  const base = normalizeSearch(`${title || 'analise'}${year ? '-' + year : ''}`)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return base || 'analise';
}

function getMovieScores(movie) {
  const computedTech = round2(
    TECHNICAL_CRITERIA.reduce((sum, c) => sum + (Number(movie[c.scoreField]) || 0), 0)
  );
  const personal = round2(Number(movie.score_personal) || 0);
  const tech =
    movie.technical_score !== undefined && movie.technical_score !== null
      ? round2(Number(movie.technical_score))
      : computedTech;
  const final =
    movie.final_score !== undefined && movie.final_score !== null
      ? round2(Number(movie.final_score))
      : round2(tech + personal);
  return { tech, personal, final };
}

function buildMetaLine(movie) {
  const parts = [];
  if (movie.release_year) parts.push(String(movie.release_year));
  if (movie.watched_date) parts.push(`Sessão: ${formatDateBR(movie.watched_date)}`);
  if (movie.director) parts.push(`Direção: ${movie.director}`);
  return parts.join(' · ');
}

function buildTemplateHeader(movie) {
  const meta = buildMetaLine(movie);
  return meta ? `${movie.title} | ${meta}` : movie.title;
}

function showToast(message, type = 'info') {
  const container = $('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 4200);
}

/* -------------------- Pôster com fallback tipográfico -------------------- */
function createPosterFallbackElement(title, year, mini = false) {
  const wrapper = document.createElement('div');
  wrapper.className = `poster-fallback${mini ? ' is-mini' : ''}`;

  const top = document.createElement('span');
  top.className = 'poster-fallback-ornament';
  top.textContent = '◆';

  const titleEl = document.createElement('span');
  titleEl.className = 'poster-fallback-title';
  titleEl.textContent = title || 'Sem Título';

  const meta = document.createElement('span');
  meta.className = 'poster-fallback-meta';
  meta.textContent = year ? String(year) : 'Arquivo';

  wrapper.append(top, titleEl, meta);
  return wrapper;
}

function mountPoster(container, url, title, year, mini = false) {
  container.innerHTML = '';
  if (isSafeHttpUrl(url)) {
    const img = document.createElement('img');
    img.src = url.trim();
    img.alt = title ? `Pôster de ${title}` : 'Pôster do filme';
    img.loading = mini ? 'lazy' : 'eager';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      container.innerHTML = '';
      container.appendChild(createPosterFallbackElement(title, year, mini));
    }, { once: true });
    container.appendChild(img);
  } else {
    container.appendChild(createPosterFallbackElement(title, year, mini));
  }
}

function renderParagraphs(container, text, emptyMessage = '') {
  container.innerHTML = '';
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    if (emptyMessage) {
      const p = document.createElement('p');
      p.className = 'muted-empty';
      p.textContent = emptyMessage;
      container.appendChild(p);
    }
    return;
  }

  const blocks = cleaned.split(/\n\s*\n/);
  for (const block of blocks) {
    const p = document.createElement('p');
    const lines = block.split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) p.appendChild(document.createElement('br'));
      p.appendChild(document.createTextNode(line));
    });
    container.appendChild(p);
  }
}

/* -------------------- Preferências locais (tema & visualização) -------------------- */
function applyTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  $('themeIconDark').classList.toggle('hidden', state.theme === 'light');
  $('themeIconLight').classList.toggle('hidden', state.theme === 'dark');
  try {
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
  } catch {
    // localStorage indisponível
  }
}

function applyViewMode(mode) {
  state.viewMode = mode === 'list' ? 'list' : 'grid';
  $('viewGridBtn').classList.toggle('active', state.viewMode === 'grid');
  $('viewGridBtn').setAttribute('aria-pressed', String(state.viewMode === 'grid'));
  $('viewListBtn').classList.toggle('active', state.viewMode === 'list');
  $('viewListBtn').setAttribute('aria-pressed', String(state.viewMode === 'list'));
  try {
    localStorage.setItem(STORAGE_KEYS.viewMode, state.viewMode);
  } catch {
    // localStorage indisponível
  }
  renderMoviesList();
}

function loadPreferences() {
  try {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
    applyTheme(savedTheme === 'light' ? 'light' : 'dark');
    const savedView = localStorage.getItem(STORAGE_KEYS.viewMode);
    state.viewMode = savedView === 'list' ? 'list' : 'grid';
  } catch {
    applyTheme('dark');
    state.viewMode = 'grid';
  }
}

/* -------------------- Sessão Supabase Auth (REST direto) -------------------- */
function saveSession(sessionData) {
  const expiresIn = Number(sessionData.expires_in) || 3600;
  const expiresAt = sessionData.expires_at
    ? Number(sessionData.expires_at)
    : Math.floor(Date.now() / 1000) + expiresIn;

  state.session = {
    access_token: sessionData.access_token,
    refresh_token: sessionData.refresh_token,
    expires_at: expiresAt,
    user: {
      id: sessionData.user?.id || '',
      email: sessionData.user?.email || '',
    },
  };

  try {
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(state.session));
  } catch {
    // Sem persistência se bloqueado
  }
}

function clearSession() {
  state.session = null;
  state.settings = { tmdb_api_key: '', omdb_api_key: '', preferred_api: 'tmdb' };
  $('settingTmdbKey').value = '';
  $('settingOmdbKey').value = '';
  try {
    localStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    // ignore
  }
  updateEditorUiState();
}

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.access_token && parsed.refresh_token && parsed.user?.id) {
      state.session = parsed;
    }
  } catch {
    clearSession();
  }
}

function parseErrorMessage(data, fallbackStatus) {
  if (!data) return `Erro HTTP ${fallbackStatus}.`;
  return (
    data.error_description ||
    data.message ||
    data.msg ||
    data.error ||
    `Erro HTTP ${fallbackStatus}.`
  );
}

async function refreshSession() {
  if (!state.session?.refresh_token || !isSupabaseConfigured()) {
    return false;
  }
  try {
    const resp = await fetch(`${getBaseUrl()}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_CONFIG.anonKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: state.session.refresh_token }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.access_token) {
      clearSession();
      return false;
    }
    saveSession(data);
    return true;
  } catch {
    return false;
  }
}

async function getValidAccessToken() {
  if (!state.session) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (state.session.expires_at && nowSec >= state.session.expires_at - 60) {
    const refreshed = await refreshSession();
    if (!refreshed) return null;
  }
  return state.session.access_token;
}

async function supabaseFetch(path, options = {}) {
  if (!isSupabaseConfigured()) {
    throw new Error('Configure a URL e a chave pública do Supabase no topo do arquivo app.js.');
  }

  const key = SUPABASE_CONFIG.anonKey.trim();
  const headers = {
    apikey: key,
    ...(options.headers || {}),
  };

  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.requireAuth) {
    const token = await getValidAccessToken();
    if (!token) {
      throw new Error('Sua sessão expirou. Faça login novamente no Modo editor.');
    }
    headers.Authorization = `Bearer ${token}`;
  } else if (state.session) {
    const token = await getValidAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else if (key.startsWith('eyJ')) {
    // Compatibilidade com chave legacy anon (JWT)
    headers.Authorization = `Bearer ${key}`;
  }

  const resp = await fetch(`${getBaseUrl()}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (resp.status === 401 && state.session && !options._retried) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return supabaseFetch(path, { ...options, _retried: true });
    }
  }

  if (resp.status === 204) return null;

  const text = await resp.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!resp.ok) {
    throw new Error(parseErrorMessage(data, resp.status));
  }
  return data;
}

async function signIn(email, password) {
  const resp = await fetch(`${getBaseUrl()}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_CONFIG.anonKey.trim(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.access_token) {
    throw new Error('E-mail ou senha inválidos (verifique suas credenciais no Supabase).');
  }
  saveSession(data);
  updateEditorUiState();
  await loadUserSettings();
  await loadMovies();
}

async function signOut() {
  try {
    if (state.session?.access_token && isSupabaseConfigured()) {
      await fetch(`${getBaseUrl()}/auth/v1/logout`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_CONFIG.anonKey.trim(),
          Authorization: `Bearer ${state.session.access_token}`,
        },
      });
    }
  } catch {
    // Mesmo offline, encerramos a sessão local
  }
  clearSession();
  closeAllModals();
  showToast('Você saiu do Modo editor.', 'info');
}

/* -------------------- Interface do Modo Editor -------------------- */
function updateEditorUiState() {
  const loggedIn = Boolean(state.session);
  $('editorToolbar').classList.toggle('hidden', !loggedIn);
  $('editorBtn').classList.toggle('is-active', loggedIn);
  $('editorBtnLabel').textContent = loggedIn ? 'Editor ativo' : 'Modo editor';
  $('emptyAddBtn').classList.toggle('hidden', !loggedIn);
  $('readerEditBtn').classList.toggle('hidden', !loggedIn);
  $('readerDeleteBtn').classList.toggle('hidden', !loggedIn);

  const lockIcon = $('editorLockIcon');
  if (loggedIn) {
    lockIcon.innerHTML = '<rect x="5" y="11" width="14" height="10" rx="1" /><path d="M8 11V7a4 4 0 0 1 7.6-1.7" />';
  } else {
    lockIcon.innerHTML = '<rect x="5" y="11" width="14" height="10" rx="1" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />';
  }

  if (loggedIn) {
    $('loggedUserEmail').textContent = state.session.user?.email || 'Conta autenticada';
  }
  renderEmptyStateContent();
}

/* -------------------- CRUD no Supabase (movies & user_settings) -------------------- */
async function loadMovies() {
  if (!isSupabaseConfigured()) {
    $('configNoticeBanner').classList.remove('hidden');
    state.movies = [];
    state.loading = false;
    $('loadingState').classList.add('hidden');
    applyFiltersAndRender();
    return;
  }

  $('configNoticeBanner').classList.add('hidden');
  state.loading = true;
  $('loadingState').classList.remove('hidden');
  $('errorState').classList.add('hidden');
  $('emptyState').classList.add('hidden');
  $('moviesContainer').innerHTML = '';

  try {
    const rows = await supabaseFetch(
      '/rest/v1/movies?select=*&order=watched_date.desc.nullslast,created_at.desc'
    );
    state.movies = Array.isArray(rows) ? rows : [];
    state.loading = false;
    $('loadingState').classList.add('hidden');
    applyFiltersAndRender();

    // Suporta link direto por hash (#filme=UUID)
    if (state.selectedMovieId) {
      const stillExists = state.movies.find((m) => m.id === state.selectedMovieId);
      if (stillExists) {
        renderReaderView(stillExists);
        $('collectionView').classList.add('hidden');
        $('readerView').classList.remove('hidden');
      } else {
        showCollectionView();
      }
    }
  } catch (err) {
    $('errorStateMsg').textContent = err.message;
    $('errorState').classList.remove('hidden');
  } finally {
    state.loading = false;
    $('loadingState').classList.add('hidden');
  }
}

async function createMovie(payload) {
  const rows = await supabaseFetch('/rest/v1/movies', {
    method: 'POST',
    requireAuth: true,
    headers: { Prefer: 'return=representation' },
    body: {
      ...payload,
      user_id: state.session.user.id,
    },
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

async function updateMovie(id, payload) {
  const rows = await supabaseFetch(`/rest/v1/movies?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    headers: { Prefer: 'return=representation' },
    body: payload,
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

async function deleteMovie(id) {
  await supabaseFetch(`/rest/v1/movies?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

async function loadUserSettings() {
  if (!state.session || !isSupabaseConfigured()) return;
  try {
    const rows = await supabaseFetch(
      `/rest/v1/user_settings?select=*&user_id=eq.${encodeURIComponent(state.session.user.id)}`
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row) {
      state.settings = {
        tmdb_api_key: row.tmdb_api_key || '',
        omdb_api_key: row.omdb_api_key || '',
        preferred_api: row.preferred_api === 'omdb' ? 'omdb' : 'tmdb',
      };
    } else {
      state.settings = { tmdb_api_key: '', omdb_api_key: '', preferred_api: 'tmdb' };
    }
    syncSettingsForm();
  } catch (err) {
    showToast(`Aviso ao carregar configurações privadas: ${err.message}`, 'error');
  }
}

async function saveUserSettingsToDb(newSettings) {
  await supabaseFetch('/rest/v1/user_settings?on_conflict=user_id', {
    method: 'POST',
    requireAuth: true,
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: {
      user_id: state.session.user.id,
      tmdb_api_key: newSettings.tmdb_api_key,
      omdb_api_key: newSettings.omdb_api_key,
      preferred_api: newSettings.preferred_api,
    },
  });
  state.settings = { ...newSettings };
}

function syncSettingsForm() {
  $('settingPreferredApi').value = state.settings.preferred_api || 'tmdb';
  $('settingTmdbKey').value = state.settings.tmdb_api_key || '';
  $('settingOmdbKey').value = state.settings.omdb_api_key || '';
  $('apiProviderSelect').value = state.settings.preferred_api || 'tmdb';
  updateApiKeyWarning();
}

function updateApiKeyWarning() {
  const provider = $('apiProviderSelect').value;
  const hasKey =
    provider === 'tmdb'
      ? Boolean(state.settings.tmdb_api_key?.trim())
      : Boolean(state.settings.omdb_api_key?.trim());
  $('apiKeyWarning').classList.toggle('hidden', hasKey);
}

/* -------------------- Estatísticas, Filtros e Ordenação -------------------- */
function renderStats() {
  const total = state.movies.length;
  $('statTotal').textContent = String(total);

  const diffCard = $('statImdbDiffCard');
  const diffEl = $('statImdbDiff');
  const subEl = $('statImdbSub');
  diffEl.classList.remove('is-higher', 'is-lower');

  if (total === 0) {
    $('statAvgFinal').textContent = '—';
    $('statAvgTech').textContent = '—';
    $('statAvgPersonal').textContent = '—';
    diffEl.textContent = '—';
    subEl.textContent = '';
    diffCard.title = '';
    return;
  }

  let sumFinal = 0;
  let sumTech = 0;
  let sumPersonal = 0;
  let sumMineWithImdb = 0;
  let sumImdb = 0;
  let imdbCount = 0;

  for (const movie of state.movies) {
    const s = getMovieScores(movie);
    sumFinal += s.final;
    sumTech += s.tech;
    sumPersonal += s.personal;

    if (movie.imdb_rating !== null && movie.imdb_rating !== undefined && movie.imdb_rating !== '') {
      const imdbVal = Number(movie.imdb_rating);
      if (Number.isFinite(imdbVal)) {
        sumImdb += imdbVal;
        sumMineWithImdb += s.final;
        imdbCount += 1;
      }
    }
  }

  $('statAvgFinal').textContent = formatScore(sumFinal / total);
  $('statAvgTech').textContent = formatScore(sumTech / total);
  $('statAvgPersonal').textContent = formatScore(sumPersonal / total);

  if (imdbCount === 0) {
    diffEl.textContent = '—';
    subEl.textContent = 'Sem notas IMDb';
    diffCard.title = 'Preencha a nota do IMDb em pelo menos uma análise para calcular a diferença.';
    return;
  }

  const avgMine = sumMineWithImdb / imdbCount;
  const avgImdb = sumImdb / imdbCount;
  const diff = round2(avgMine - avgImdb);

  if (diff > 0) {
    diffEl.textContent = `+${formatScore(diff)}`;
    diffEl.classList.add('is-higher');
  } else if (diff < 0) {
    diffEl.textContent = formatScore(diff);
    diffEl.classList.add('is-lower');
  } else {
    diffEl.textContent = '0,0';
  }

  subEl.textContent =
    imdbCount === total
      ? `IMDb ${formatScore(avgImdb)}`
      : `${formatScore(avgMine)} × ${formatScore(avgImdb)} (${imdbCount}/${total})`;

  diffCard.title = `Comparando ${imdbCount} de ${total} filmes com nota no IMDb: sua média ${formatScore(avgMine)} vs. IMDb ${formatScore(avgImdb)}.`;
}

function applyFiltersAndRender() {
  renderStats();

  const q = normalizeSearch(state.searchQuery.trim());
  const range = state.scoreFilter;

  const filtered = state.movies.filter((movie) => {
    if (range !== 'all') {
      const [minStr, maxStr] = range.split('-');
      const finalScore = getMovieScores(movie).final;
      if (finalScore < Number(minStr) || finalScore > Number(maxStr)) return false;
    }

    if (q) {
      const haystack = normalizeSearch([
        movie.title,
        movie.original_title,
        movie.director,
        movie.genres,
        movie.release_year,
        movie.review_text,
      ].join(' '));
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const sa = getMovieScores(a);
    const sb = getMovieScores(b);
    switch (state.sortBy) {
      case 'watched_asc':
        return (a.watched_date || '9999-99-99').localeCompare(b.watched_date || '9999-99-99');
      case 'final_desc':
        return sb.final - sa.final || a.title.localeCompare(b.title, 'pt-BR');
      case 'final_asc':
        return sa.final - sb.final || a.title.localeCompare(b.title, 'pt-BR');
      case 'tech_desc':
        return sb.tech - sa.tech || sb.final - sa.final;
      case 'tech_asc':
        return sa.tech - sb.tech || sa.final - sb.final;
      case 'personal_desc':
        return sb.personal - sa.personal || sb.final - sa.final;
      case 'personal_asc':
        return sa.personal - sb.personal || sa.final - sb.final;
      case 'year_desc':
        return (b.release_year || 0) - (a.release_year || 0);
      case 'year_asc':
        return (a.release_year || 9999) - (b.release_year || 9999);
      case 'title_asc':
        return a.title.localeCompare(b.title, 'pt-BR');
      case 'title_desc':
        return b.title.localeCompare(a.title, 'pt-BR');
      case 'imdb_desc': {
        const ia = a.imdb_rating === null || a.imdb_rating === undefined ? -1 : Number(a.imdb_rating);
        const ib = b.imdb_rating === null || b.imdb_rating === undefined ? -1 : Number(b.imdb_rating);
        return ib - ia || sb.final - sa.final;
      }
      case 'watched_desc':
      default:
        return (b.watched_date || '').localeCompare(a.watched_date || '') ||
          (b.created_at || '').localeCompare(a.created_at || '');
    }
  });

  state.filteredMovies = filtered;
  renderMoviesList();
}

function renderEmptyStateContent() {
  const hasMovies = state.movies.length > 0;
  if (!hasMovies) {
    $('emptyStateTitle').textContent = 'O BMDb ainda está em branco';
    $('emptyStateDesc').textContent = state.session
      ? 'Comece adicionando sua primeira análise manualmente ou usando a busca integrada (TMDb / OMDb).'
      : 'Nenhuma análise foi registrada até o momento. Quando novas sessões forem catalogadas, elas aparecerão aqui.';
    $('emptyAddBtn').classList.toggle('hidden', !state.session);
  } else {
    $('emptyStateTitle').textContent = 'Nenhum filme encontrado';
    $('emptyStateDesc').textContent = 'Tente ajustar o termo de pesquisa ou a faixa de nota selecionada.';
    $('emptyAddBtn').classList.add('hidden');
  }
}

function renderMoviesList() {
  const container = $('moviesContainer');
  container.innerHTML = '';

  if (state.loading || !$('errorState').classList.contains('hidden')) return;

  const totalAll = state.movies.length;
  const totalFiltered = state.filteredMovies.length;

  if (totalAll === 0) {
    $('resultsCount').textContent = '';
  } else if (totalFiltered === totalAll) {
    $('resultsCount').textContent = `${totalAll} ${totalAll === 1 ? 'filme' : 'filmes'}`;
  } else {
    $('resultsCount').textContent = `Exibindo ${totalFiltered} de ${totalAll}`;
  }

  renderEmptyStateContent();
  if (totalFiltered === 0) {
    $('emptyState').classList.remove('hidden');
    return;
  }

  $('emptyState').classList.add('hidden');
  container.className = state.viewMode === 'list' ? 'movies-list' : 'movies-grid';

  for (const movie of state.filteredMovies) {
    const scores = getMovieScores(movie);

    if (state.viewMode === 'list') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'movie-row';
      btn.dataset.movieId = movie.id;

      const posterWrap = document.createElement('div');
      posterWrap.className = 'movie-row-poster';
      mountPoster(posterWrap, movie.poster_url, movie.title, movie.release_year, true);

      const info = document.createElement('div');
      info.className = 'movie-row-info';

      const title = document.createElement('div');
      title.className = 'movie-row-title';
      title.textContent = movie.title;

      const meta = document.createElement('div');
      meta.className = 'movie-row-meta';
      meta.textContent = buildMetaLine(movie) || movie.genres || 'Sem detalhes';

      const excerpt = document.createElement('div');
      excerpt.className = 'movie-row-excerpt';
      excerpt.textContent = (movie.review_text || '').replace(/\s+/g, ' ').trim();

      info.append(title, meta);
      if (excerpt.textContent) info.appendChild(excerpt);

      const scoresEl = document.createElement('div');
      scoresEl.className = 'movie-row-scores';

      const finalBadge = document.createElement('span');
      finalBadge.className = 'row-final-badge';
      finalBadge.textContent = `${formatScore(scores.final)} / 10`;

      const subScores = document.createElement('span');
      subScores.className = 'row-sub-scores';
      const subParts = [`Téc ${formatScore(scores.tech)}`, `Gosto ${formatScore(scores.personal)}`];
    if (movie.imdb_rating !== null && movie.imdb_rating !== undefined) {
      subParts.push(`IMDb ${formatImdbRating(movie.imdb_rating)}`);
    }
    subScores.textContent = subParts.join(' · ');

      scoresEl.append(finalBadge, subScores);
      btn.append(posterWrap, info, scoresEl);
      container.appendChild(btn);
    } else {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'movie-card';
      card.dataset.movieId = movie.id;

      const posterWrap = document.createElement('div');
      posterWrap.className = 'movie-card-poster';
      mountPoster(posterWrap, movie.poster_url, movie.title, movie.release_year, false);

      const badge = document.createElement('span');
      badge.className = 'movie-card-score';
      badge.textContent = formatScore(scores.final);
      posterWrap.appendChild(badge);

      const body = document.createElement('div');
      body.className = 'movie-card-body';

      const title = document.createElement('div');
      title.className = 'movie-card-title';
      title.textContent = movie.title;

      const metaParts = [];
      if (movie.release_year) metaParts.push(String(movie.release_year));
      if (movie.director) metaParts.push(movie.director);
      const meta = document.createElement('div');
      meta.className = 'movie-card-meta';
      meta.textContent = metaParts.join(' · ') || '—';

      const sub = document.createElement('div');
      sub.className = 'movie-card-sub';
      const dateSpan = document.createElement('span');
      dateSpan.textContent = movie.watched_date ? formatDateBR(movie.watched_date) : 'Sem data';
      const rightSpan = document.createElement('span');
    if (movie.imdb_rating !== null && movie.imdb_rating !== undefined) {
      rightSpan.className = 'movie-card-imdb';
      rightSpan.textContent = `IMDb ${formatImdbRating(movie.imdb_rating)}`;
    } else {
      rightSpan.textContent = `Téc ${formatScore(scores.tech)}`;
    }
    sub.append(dateSpan, rightSpan);

      body.append(title, meta, sub);
      card.append(posterWrap, body);
      container.appendChild(card);
    }
  }
}

/* -------------------- Visão de Leitura -------------------- */
function showCollectionView() {
  state.selectedMovieId = null;
  if (window.location.hash.startsWith('#filme=')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  $('readerView').classList.add('hidden');
  $('collectionView').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openReaderView(movieId) {
  const movie = state.movies.find((m) => m.id === movieId);
  if (!movie) return;
  state.selectedMovieId = movieId;
  history.replaceState(null, '', `#filme=${encodeURIComponent(movieId)}`);
  renderReaderView(movie);
  $('collectionView').classList.add('hidden');
  $('readerView').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderReaderView(movie) {
  const scores = getMovieScores(movie);

  // Backdrop
  const backdropImg = $('readerBackdropImg');
  if (isSafeHttpUrl(movie.backdrop_url)) {
    backdropImg.src = movie.backdrop_url.trim();
    backdropImg.classList.remove('hidden');
    backdropImg.onerror = () => {
      backdropImg.classList.add('hidden');
      backdropImg.removeAttribute('src');
    };
  } else {
    backdropImg.classList.add('hidden');
    backdropImg.removeAttribute('src');
  }

  // Pôster
  mountPoster($('readerPosterSlot'), movie.poster_url, movie.title, movie.release_year, false);

  // Cabeçalho
  $('readerTitle').textContent = movie.title;

  const origEl = $('readerOriginalTitle');
  if (movie.original_title && normalizeSearch(movie.original_title) !== normalizeSearch(movie.title)) {
    origEl.textContent = movie.original_title;
    origEl.classList.remove('hidden');
  } else {
    origEl.classList.add('hidden');
  }

  $('readerMetaLine').textContent = buildMetaLine(movie) || 'Registro sem data de sessão';

  // Tags (gêneros e duração)
  const tagsEl = $('readerTags');
  tagsEl.innerHTML = '';
  if (movie.genres) {
    movie.genres.split(',').map((g) => g.trim()).filter(Boolean).forEach((genre) => {
      const span = document.createElement('span');
      span.className = 'tag';
      span.textContent = genre;
      tagsEl.appendChild(span);
    });
  }
  if (movie.runtime_minutes) {
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = `${movie.runtime_minutes} min`;
    tagsEl.appendChild(span);
  }

  // Notas principais
  $('readerFinalScore').textContent = formatScore(scores.final);
  $('readerTechMini').textContent = `${formatScore(scores.tech)} / 5`;
  $('readerPersonalMini').textContent = `${formatScore(scores.personal)} / 5`;
  $('readerTechTotal').textContent = `${formatScore(scores.tech)} / 5`;
  $('readerPersonalScore').textContent = `${formatScore(scores.personal)} / 5`;
  $('readerPersonalBar').style.width = `${Math.min(100, Math.max(0, (scores.personal / 5) * 100))}%`;
  // Comparação com IMDb (opcional)
  const hasImdb = movie.imdb_rating !== null && movie.imdb_rating !== undefined;
  $('readerImdbSep').classList.toggle('hidden', !hasImdb);
  $('readerImdbBlock').classList.toggle('hidden', !hasImdb);
  if (hasImdb) {
    const imdbNum = Number(movie.imdb_rating);
    $('readerImdbValue').textContent = `${formatImdbRating(imdbNum)} / 10`;

    const diff = round2(scores.final - imdbNum);
    const diffEl = $('readerImdbDiff');
    diffEl.classList.remove('is-higher', 'is-lower');
    if (diff > 0) {
      diffEl.textContent = `Sua nota: +${formatScore(diff)}`;
      diffEl.classList.add('is-higher');
    } else if (diff < 0) {
      diffEl.textContent = `Sua nota: ${formatScore(diff)}`;
      diffEl.classList.add('is-lower');
    } else {
      diffEl.textContent = 'Igual à sua nota';
    }

    const linkEl = $('readerImdbLink');
    const cleanImdbId = sanitizeImdbId(movie.imdb_id);
    if (cleanImdbId) {
      linkEl.href = `https://www.imdb.com/title/${encodeURIComponent(cleanImdbId)}/`;
      linkEl.classList.remove('hidden');
    } else {
      linkEl.classList.add('hidden');
      linkEl.removeAttribute('href');
    }
  }

  // Aviso de spoilers
  $('readerSpoilerBanner').classList.toggle('hidden', !movie.has_spoilers);

  // Sinopse
  if (String(movie.synopsis || '').trim()) {
    $('readerSynopsis').textContent = movie.synopsis.trim();
    $('readerSynopsisWrap').classList.remove('hidden');
  } else {
    $('readerSynopsisWrap').classList.add('hidden');
  }

  // Review livre
  renderParagraphs($('readerReview'), movie.review_text, 'Nenhum texto de review registrado.');

  // Critérios técnicos
  const listEl = $('readerCriteriaList');
  listEl.innerHTML = '';
  for (const c of TECHNICAL_CRITERIA) {
    const val = round2(Number(movie[c.scoreField]) || 0);
    const card = document.createElement('div');
    card.className = 'criterion-card';

    const head = document.createElement('div');
    head.className = 'criterion-card-head';

    const left = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.className = 'criterion-title';
    h3.textContent = `${c.index}. ${c.label}`;
    const guide = document.createElement('p');
    guide.className = 'criterion-guide';
    guide.textContent = c.guide;
    left.append(h3, guide);

    const scoreEl = document.createElement('strong');
    scoreEl.className = 'criterion-score';
    scoreEl.textContent = `${formatScore(val)} / 1`;

    head.append(left, scoreEl);

    const track = document.createElement('div');
    track.className = 'score-bar-track';
    const fill = document.createElement('div');
    fill.className = 'score-bar-fill';
    fill.style.width = `${Math.min(100, Math.max(0, val * 100))}%`;
    track.appendChild(fill);

    const notes = document.createElement('div');
    notes.className = 'criterion-notes';
    renderParagraphs(notes, movie[c.notesField], 'Sem justificativa registrada.');

    card.append(head, track, notes);
    listEl.appendChild(card);
  }

  // Gosto Pessoal
  renderParagraphs($('readerPersonalNotes'), movie.notes_personal, 'Sem comentário registrado.');

  // Resumo final
  $('readerSummaryFinal').textContent = `${formatScore(scores.final)} / 10`;
  $('readerSummaryFormula').textContent =
    `Análise Técnica (${formatScore(scores.tech)} / 5) + Gosto Pessoal (${formatScore(scores.personal)} / 5)`;

  const metaParts = [];
  if (movie.external_source === 'tmdb') metaParts.push('Metadados: TMDb');
  else if (movie.external_source === 'omdb') metaParts.push('Metadados: OMDb');
  else metaParts.push('Metadados: Manual');
  if (movie.updated_at) metaParts.push(`Atualizado em ${formatDateBR(movie.updated_at)}`);
  $('readerFooterMeta').textContent = metaParts.join(' · ');

  updateEditorUiState();
}

/* -------------------- Exportação (Template .txt, Copiar, Backup .json) -------------------- */
function buildTemplateText(movie) {
  const scores = getMovieScores(movie);
  const lines = [buildTemplateHeader(movie)];
  if (movie.has_spoilers) {
    lines.push('Este documento pode conter spoilers.');
  }
  lines.push('');
  lines.push('REVIEW');
  lines.push((movie.review_text || '').trim() || '(sem texto)');
  lines.push('');
  lines.push(`ANÁLISE TÉCNICA (${formatScore(scores.tech)} / 5)`);

  for (const c of TECHNICAL_CRITERIA) {
    const val = round2(Number(movie[c.scoreField]) || 0);
    lines.push(`${c.index}. ${c.label}: ${formatScore(val)} / 1`);
    const note = (movie[c.notesField] || '').trim();
    if (note) {
      lines.push(`   ${note.replace(/\n/g, '\n   ')}`);
    }
  }

  lines.push('');
  lines.push(`GOSTO PESSOAL: ${formatScore(scores.personal)} / 5`);
  const personalNote = (movie.notes_personal || '').trim();
  if (personalNote) {
    lines.push(personalNote);
  }
  lines.push('');
  lines.push(`NOTA FINAL: ${formatScore(scores.final)} / 10`);

  return lines.join('\n');
}

async function copyCurrentReview() {
  const movie = state.movies.find((m) => m.id === state.selectedMovieId);
  if (!movie) return;
  const text = buildTemplateText(movie);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Análise copiada no formato do template.', 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('Análise copiada.', 'success');
  }
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCurrentTxt() {
  const movie = state.movies.find((m) => m.id === state.selectedMovieId);
  if (!movie) return;
  const text = buildTemplateText(movie);
  const filename = `${sanitizeFilename(movie.title, movie.release_year)}.txt`;
  downloadBlob(text, filename, 'text/plain;charset=utf-8');
  showToast(`Arquivo ${filename} exportado.`, 'success');
}

function exportBackupJson() {
  const cleanMovies = state.movies.map((m) => ({
    title: m.title,
    original_title: m.original_title || '',
    release_year: m.release_year ?? null,
    director: m.director || '',
    genres: m.genres || '',
    runtime_minutes: m.runtime_minutes ?? null,
    poster_url: m.poster_url || '',
    backdrop_url: m.backdrop_url || '',
    synopsis: m.synopsis || '',
    external_source: m.external_source || 'manual',
    external_id: m.external_id || '',
    watched_date: m.watched_date || null,
    has_spoilers: Boolean(m.has_spoilers),
    review_text: m.review_text || '',
    score_script: Number(m.score_script) || 0,
    notes_script: m.notes_script || '',
    score_direction: Number(m.score_direction) || 0,
    notes_direction: m.notes_direction || '',
    score_acting: Number(m.score_acting) || 0,
    notes_acting: m.notes_acting || '',
    score_cinematography: Number(m.score_cinematography) || 0,
    notes_cinematography: m.notes_cinematography || '',
    score_sound: Number(m.score_sound) || 0,
    notes_sound: m.notes_sound || '',
    score_personal: Number(m.score_personal) || 0,
    notes_personal: m.notes_personal || '',
    imdb_id: m.imdb_id || '',
    imdb_rating: m.imdb_rating ?? null,
  }));

  const payload = {
    app: 'BMDb',
    version: 1,
    exported_at: new Date().toISOString(),
    total: cleanMovies.length,
    movies: cleanMovies,
  };

  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlob(
    JSON.stringify(payload, null, 2),
    `bmdb-backup-${dateStamp}.json`,
    'application/json;charset=utf-8'
  );
  showToast('Backup .json exportado (sem chaves de API).', 'success');
}

function clampNumber(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return round2(Math.min(max, Math.max(min, num)));
}

function sanitizeImportedMovie(raw) {
  const title = String(raw?.title || '').trim();
  if (!title) return null;

  const yearRaw = Number.parseInt(raw.release_year, 10);
  const year = Number.isFinite(yearRaw) && yearRaw >= 1880 && yearRaw <= 2100 ? yearRaw : null;

  const runRaw = Number.parseInt(raw.runtime_minutes, 10);
  const runtime = Number.isFinite(runRaw) && runRaw > 0 && runRaw <= 1000 ? runRaw : null;

  const watchedRaw = String(raw.watched_date || '').trim();
  const watchedDate = /^\d{4}-\d{2}-\d{2}$/.test(watchedRaw) ? watchedRaw : null;

  const src = String(raw.external_source || 'manual').toLowerCase();
  const externalSource = ['manual', 'tmdb', 'omdb'].includes(src) ? src : 'manual';

  const imdbParsed = parseOptionalImdbRating(raw.imdb_rating);
    const imdbRating = imdbParsed.ok ? imdbParsed.value : null;
    const imdbId = sanitizeImdbId(raw.imdb_id);

  return {
    user_id: state.session.user.id,
    title,
    original_title: String(raw.original_title || '').trim(),
    release_year: year,
    director: String(raw.director || '').trim(),
    genres: String(raw.genres || '').trim(),
    runtime_minutes: runtime,
    poster_url: isSafeHttpUrl(raw.poster_url) ? String(raw.poster_url).trim() : '',
    backdrop_url: isSafeHttpUrl(raw.backdrop_url) ? String(raw.backdrop_url).trim() : '',
    synopsis: String(raw.synopsis || '').trim(),
    external_source: externalSource,
    external_id: String(raw.external_id || '').trim(),
    watched_date: watchedDate,
    has_spoilers: raw.has_spoilers !== false,
    review_text: String(raw.review_text || '').trim(),
    score_script: clampNumber(raw.score_script, 0, 1, 0),
    notes_script: String(raw.notes_script || '').trim(),
    score_direction: clampNumber(raw.score_direction, 0, 1, 0),
    notes_direction: String(raw.notes_direction || '').trim(),
    score_acting: clampNumber(raw.score_acting, 0, 1, 0),
    notes_acting: String(raw.notes_acting || '').trim(),
    score_cinematography: clampNumber(raw.score_cinematography, 0, 1, 0),
    notes_cinematography: String(raw.notes_cinematography || '').trim(),
    score_sound: clampNumber(raw.score_sound, 0, 1, 0),
    notes_sound: String(raw.notes_sound || '').trim(),
    score_personal: clampNumber(raw.score_personal, 0, 5, 0),
    notes_personal: String(raw.notes_personal || '').trim(),
    imdb_id: imdbId,
    imdb_rating: imdbRating,
  };
}

function movieDedupeKey(m) {
  return `${normalizeSearch(m.title)}|${m.release_year || ''}|${m.watched_date || ''}`;
}

async function handleImportJsonFile(file) {
  if (!state.session) {
    showToast('Faça login no Modo editor para importar backups.', 'error');
    return;
  }
  const statusEl = $('importStatus');
  statusEl.classList.add('hidden');

  let parsed;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    statusEl.textContent = 'Arquivo JSON inválido.';
    statusEl.classList.remove('hidden');
    return;
  }

  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.movies) ? parsed.movies : null;
  if (!rawList || rawList.length === 0) {
    statusEl.textContent = 'Nenhum registro encontrado no arquivo JSON.';
    statusEl.classList.remove('hidden');
    return;
  }

  const existingKeys = new Set(state.movies.map(movieDedupeKey));
  const toInsert = [];
  let skipped = 0;

  for (const item of rawList) {
    const sanitized = sanitizeImportedMovie(item);
    if (!sanitized) {
      skipped += 1;
      continue;
    }
    const key = movieDedupeKey(sanitized);
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(key);
    toInsert.push(sanitized);
  }

  if (toInsert.length === 0) {
    statusEl.textContent = `Todos os ${rawList.length} registros já existem ou são inválidos.`;
    statusEl.classList.remove('hidden');
    return;
  }

  const ok = await showConfirmModal(
    'Importar backup',
    `Deseja importar ${toInsert.length} ${toInsert.length === 1 ? 'análise nova' : 'análises novas'}?` +
      (skipped > 0 ? ` (${skipped} ${skipped === 1 ? 'item ignorado' : 'itens ignorados'} por duplicidade ou erro.)` : ''),
    'Importar',
    false
  );
  if (!ok) return;

  try {
    statusEl.textContent = `Importando ${toInsert.length} análises...`;
    statusEl.classList.remove('hidden');

    const chunkSize = 20;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const chunk = toInsert.slice(i, i + chunkSize);
      await supabaseFetch('/rest/v1/movies', {
        method: 'POST',
        requireAuth: true,
        headers: { Prefer: 'return=minimal' },
        body: chunk,
      });
    }

    await loadMovies();
    statusEl.textContent = `Importação concluída: ${toInsert.length} adicionada(s), ${skipped} ignorada(s).`;
    showToast('Backup importado com sucesso!', 'success');
  } catch (err) {
    statusEl.textContent = `Erro na importação: ${err.message}`;
    showToast(`Erro ao importar: ${err.message}`, 'error');
  }
}

/* -------------------- Integração TMDb & OMDb (2 etapas) -------------------- */
async function runApiSearch() {
  const provider = $('apiProviderSelect').value;
  const query = $('apiSearchQuery').value.trim();
  const statusEl = $('apiSearchStatus');
  const resultsEl = $('apiSearchResults');

  resultsEl.innerHTML = '';
  resultsEl.classList.add('hidden');
  statusEl.classList.remove('hidden');

  if (!query) {
    statusEl.textContent = 'Digite um título para pesquisar.';
    return;
  }

  const apiKey = provider === 'tmdb'
    ? state.settings.tmdb_api_key?.trim()
    : state.settings.omdb_api_key?.trim();

  if (!apiKey) {
    statusEl.textContent = `Configure sua chave da API ${provider.toUpperCase()} antes de pesquisar.`;
    updateApiKeyWarning();
    return;
  }

  statusEl.textContent = 'Pesquisando...';
  $('apiSearchBtn').disabled = true;

  try {
    let items = [];
    if (provider === 'tmdb') {
      const url = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&language=pt-BR&include_adult=false&query=${encodeURIComponent(query)}`;
      const resp = await fetch(url);
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.status_message || `TMDb retornou erro HTTP ${resp.status}.`);
      }
      items = (data?.results || []).slice(0, 10).map((m) => ({
        provider: 'tmdb',
        id: String(m.id),
        title: m.title || m.original_title || 'Sem título',
        originalTitle: m.original_title || '',
        year: m.release_date ? m.release_date.slice(0, 4) : '',
        posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '',
      }));
    } else {
      const url = `https://www.omdbapi.com/?apikey=${encodeURIComponent(apiKey)}&type=movie&s=${encodeURIComponent(query)}`;
      const resp = await fetch(url);
      const data = await resp.json().catch(() => null);
      if (!resp.ok || data?.Response !== 'True') {
        throw new Error(data?.Error || 'Nenhum filme encontrado na OMDb.');
      }
      items = (data.Search || []).slice(0, 10).map((m) => ({
        provider: 'omdb',
        id: m.imdbID,
        title: m.Title || 'Sem título',
        originalTitle: '',
        year: m.Year || '',
        posterUrl: isSafeHttpUrl(m.Poster) ? m.Poster : '',
      }));
    }

    if (items.length === 0) {
      statusEl.textContent = 'Nenhum resultado encontrado para essa busca.';
      return;
    }

    statusEl.textContent = `${items.length} resultado(s) — clique no filme desejado para preencher o formulário.`;
    resultsEl.classList.remove('hidden');

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'api-result-item';
      btn.dataset.provider = item.provider;
      btn.dataset.externalId = item.id;

      const thumb = document.createElement('div');
      thumb.className = 'api-result-thumb';
      mountPoster(thumb, item.posterUrl, item.title, item.year, true);

      const info = document.createElement('div');
      info.className = 'api-result-info';
      const t = document.createElement('div');
      t.className = 'api-result-title';
      t.textContent = item.title;
      const meta = document.createElement('div');
      meta.className = 'api-result-meta';
      meta.textContent = [item.year, item.provider.toUpperCase()].filter(Boolean).join(' · ');

      info.append(t, meta);
      btn.append(thumb, info);
      resultsEl.appendChild(btn);
    }
  } catch (err) {
    statusEl.textContent = `Erro na busca: ${err.message}`;
  } finally {
    $('apiSearchBtn').disabled = false;
  }
}

async function fetchApiDetailsAndFill(provider, externalId) {
  const statusEl = $('apiSearchStatus');
  const apiKey = provider === 'tmdb'
    ? state.settings.tmdb_api_key?.trim()
    : state.settings.omdb_api_key?.trim();

  if (!apiKey) {
    showToast(`Chave ${provider.toUpperCase()} não configurada.`, 'error');
    return;
  }

  statusEl.classList.remove('hidden');
  statusEl.textContent = 'Carregando detalhes completos do filme...';

  try {
    if (provider === 'tmdb') {
      const url = `https://api.themoviedb.org/3/movie/${encodeURIComponent(externalId)}?api_key=${encodeURIComponent(apiKey)}&language=pt-BR&append_to_response=credits`;
      const resp = await fetch(url);
      const d = await resp.json().catch(() => null);
      if (!resp.ok || !d?.id) {
        throw new Error(d?.status_message || 'Falha ao obter detalhes no TMDb.');
      }
      const directors = (d.credits?.crew || [])
        .filter((p) => p.job === 'Director')
        .map((p) => p.name)
        .filter(Boolean)
        .join(', ');
      const genres = (d.genres || []).map((g) => g.name).filter(Boolean).join(', ');

      $('fieldTitle').value = d.title || d.original_title || '';
      $('fieldOriginalTitle').value = d.original_title || '';
      $('fieldYear').value = d.release_date ? d.release_date.slice(0, 4) : '';
      $('fieldDirector').value = directors;
      $('fieldGenres').value = genres;
      $('fieldRuntime').value = d.runtime > 0 ? String(d.runtime) : '';
      $('fieldPosterUrl').value = d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : '';
      $('fieldBackdropUrl').value = d.backdrop_path ? `https://image.tmdb.org/t/p/w1280${d.backdrop_path}` : '';
      $('fieldSynopsis').value = d.overview || '';
      $('fieldExternalSource').value = 'tmdb';
      $('fieldExternalId').value = String(d.id);
      const imdbId = sanitizeImdbId(d.imdb_id);
      $('fieldImdbId').value = imdbId;
      $('fieldImdbRating').value = '';

      // Se houver chave OMDb salva, busca a nota real do IMDb automaticamente
      const omdbKey = state.settings.omdb_api_key?.trim();
      if (imdbId && omdbKey) {
        try {
            const omdbResp = await fetch(
            `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&i=${encodeURIComponent(imdbId)}`
            );
            const omdbData = await omdbResp.json().catch(() => null);
            if (omdbResp.ok && omdbData?.Response === 'True' && omdbData.imdbRating && omdbData.imdbRating !== 'N/A') {
            const parsedRating = parseOptionalImdbRating(omdbData.imdbRating);
            if (parsedRating.ok && parsedRating.value !== null) {
                $('fieldImdbRating').value = formatImdbRating(parsedRating.value);
            }
            }
        } catch {
            // Falha silenciosa: mantém os demais dados preenchidos
        }
      }
    } else {
      const cleanOmdb = (v) => (v && v !== 'N/A' ? String(v).trim() : '');
      const url = `https://www.omdbapi.com/?apikey=${encodeURIComponent(apiKey)}&i=${encodeURIComponent(externalId)}&plot=full`;
      const resp = await fetch(url);
      const d = await resp.json().catch(() => null);
      if (!resp.ok || d?.Response !== 'True') {
        throw new Error(d?.Error || 'Falha ao obter detalhes na OMDb.');
      }
      const yearMatch = /\d{4}/.exec(cleanOmdb(d.Year));
      const runMatch = /\d+/.exec(cleanOmdb(d.Runtime));
      const poster = cleanOmdb(d.Poster);

      $('fieldTitle').value = cleanOmdb(d.Title);
      $('fieldOriginalTitle').value = '';
      $('fieldYear').value = yearMatch ? yearMatch[0] : '';
      $('fieldDirector').value = cleanOmdb(d.Director);
      $('fieldGenres').value = cleanOmdb(d.Genre);
      $('fieldRuntime').value = runMatch && Number(runMatch[0]) <= 1000 ? runMatch[0] : '';
      $('fieldPosterUrl').value = isSafeHttpUrl(poster) ? poster : '';
      $('fieldBackdropUrl').value = '';
      $('fieldSynopsis').value = cleanOmdb(d.Plot);
      $('fieldExternalSource').value = 'omdb';
      $('fieldExternalId').value = externalId;
      const imdbRatingRaw = cleanOmdb(d.imdbRating);
      const parsedRating = parseOptionalImdbRating(imdbRatingRaw);
      $('fieldImdbId').value = sanitizeImdbId(cleanOmdb(d.imdbID) || externalId);
      $('fieldImdbRating').value =
        parsedRating.ok && parsedRating.value !== null ? formatImdbRating(parsedRating.value) : '';
    }

    refreshFormPosterPreview();
    $('apiSearchResults').classList.add('hidden');
    statusEl.textContent = 'Metadados preenchidos! Confira os campos e escreva sua análise abaixo.';
    showToast('Metadados do filme preenchidos.', 'success');
  } catch (err) {
    statusEl.textContent = `Erro ao buscar detalhes: ${err.message}`;
    showToast(err.message, 'error');
  }
}

/* -------------------- Modais & Formulário de Análise -------------------- */
function syncBodyModalState() {
  const anyOpen = Array.from(document.querySelectorAll('.modal-backdrop')).some(
    (el) => !el.classList.contains('hidden')
  );
  document.body.classList.toggle('modal-open', anyOpen);
}

function openModal(id) {
  $(id).classList.remove('hidden');
  syncBodyModalState();
}

function closeModal(id) {
  $(id).classList.add('hidden');
  syncBodyModalState();
}

function closeAllModals() {
  for (const el of document.querySelectorAll('.modal-backdrop')) {
    el.classList.add('hidden');
  }
  syncBodyModalState();
}

function showConfirmModal(title, message, okLabel = 'Confirmar', danger = true) {
  $('confirmTitle').textContent = title;
  $('confirmMessage').textContent = message;
  const okBtn = $('confirmOkBtn');
  okBtn.textContent = okLabel;
  okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
  openModal('confirmModal');

  return new Promise((resolve) => {
    state.confirmResolver = resolve;
  });
}

function resolveConfirm(result) {
  closeModal('confirmModal');
  if (state.confirmResolver) {
    const fn = state.confirmResolver;
    state.confirmResolver = null;
    fn(result);
  }
}

function getTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getFormSnapshot() {
  const inputs = $('movieForm').querySelectorAll('input, textarea, select');
  return Array.from(inputs)
    .map((el) => (el.type === 'checkbox' ? String(el.checked) : el.value))
    .join('\x1e');
}

function refreshFormPosterPreview() {
  mountPoster(
    $('fieldPosterPreview'),
    $('fieldPosterUrl').value.trim(),
    $('fieldTitle').value.trim(),
    $('fieldYear').value.trim(),
    false
  );
}

function updateLiveScores() {
  let techSum = 0;
  for (const c of TECHNICAL_CRITERIA) {
    const parsed = parseDecimalInput($(c.scoreInputId).value, 1, c.label);
    if (parsed.ok) techSum += parsed.value;
  }
  const tech = round2(techSum);

  const pParsed = parseDecimalInput($('scorePersonal').value, 5, 'Gosto Pessoal');
  const personal = pParsed.ok ? pParsed.value : 0;
  const final = round2(tech + personal);

  $('liveTechScore').textContent = `${formatScore(tech)} / 5`;
  $('livePersonalScore').textContent = `${formatScore(personal)} / 5`;
  $('liveFinalScore').textContent = `${formatScore(final)} / 10`;
}

function openMovieEditor(movie = null) {
  if (!state.session) {
    openModal('loginModal');
    return;
  }

  $('formError').classList.add('hidden');
  $('apiSearchStatus').classList.add('hidden');
  $('apiSearchResults').classList.add('hidden');
  $('apiSearchResults').innerHTML = '';
  $('apiSearchQuery').value = '';
  $('apiProviderSelect').value = state.settings.preferred_api || 'tmdb';
  updateApiKeyWarning();

  if (movie) {
    $('editorModalTitle').textContent = 'Editar Análise';
    $('fieldMovieId').value = movie.id;
    $('fieldExternalSource').value = movie.external_source || 'manual';
    $('fieldExternalId').value = movie.external_id || '';
    $('fieldTitle').value = movie.title || '';
    $('fieldOriginalTitle').value = movie.original_title || '';
    $('fieldYear').value = movie.release_year ?? '';
    $('fieldWatchedDate').value = movie.watched_date || '';
    $('fieldRuntime').value = movie.runtime_minutes ?? '';
    $('fieldDirector').value = movie.director || '';
    $('fieldGenres').value = movie.genres || '';
    $('fieldPosterUrl').value = movie.poster_url || '';
    $('fieldBackdropUrl').value = movie.backdrop_url || '';
    $('fieldSynopsis').value = movie.synopsis || '';
    $('fieldHasSpoilers').checked = Boolean(movie.has_spoilers);
    $('fieldReview').value = movie.review_text || '';

    for (const c of TECHNICAL_CRITERIA) {
      $(c.scoreInputId).value = formatScore(movie[c.scoreField] || 0);
      $(c.notesInputId).value = movie[c.notesField] || '';
    }
    $('scorePersonal').value = formatScore(movie.score_personal || 0);
    $('notesPersonal').value = movie.notes_personal || '';
    $('fieldImdbId').value = movie.imdb_id || '';
    $('fieldImdbRating').value =
      movie.imdb_rating !== null && movie.imdb_rating !== undefined
        ? formatImdbRating(movie.imdb_rating)
        : '';
  } else {
    $('editorModalTitle').textContent = 'Nova Análise';
    $('movieForm').reset();
    $('fieldMovieId').value = '';
    $('fieldExternalSource').value = 'manual';
    $('fieldExternalId').value = '';
    $('fieldWatchedDate').value = getTodayIso();
    $('fieldHasSpoilers').checked = true;
    for (const c of TECHNICAL_CRITERIA) {
      $(c.scoreInputId).value = '';
    }
    $('scorePersonal').value = '';
  }

  refreshFormPosterPreview();
  updateLiveScores();
  state.formInitialSnapshot = getFormSnapshot();
  openModal('editorModal');
  $('fieldTitle').focus();
}

async function attemptCloseEditorModal() {
  const dirty = getFormSnapshot() !== state.formInitialSnapshot;
  if (dirty) {
    const discard = await showConfirmModal(
      'Descartar alterações?',
      'Você fez alterações não salvas neste formulário. Deseja realmente fechar?',
      'Descartar',
      true
    );
    if (!discard) return;
  }
  closeModal('editorModal');
}

async function handleMovieFormSubmit(event) {
  event.preventDefault();
  const errorEl = $('formError');
  errorEl.classList.add('hidden');

  const title = $('fieldTitle').value.trim();
  if (!title) {
    errorEl.textContent = 'Informe o título do filme.';
    errorEl.classList.remove('hidden');
    $('fieldTitle').focus();
    return;
  }

  const posterUrl = $('fieldPosterUrl').value.trim();
  if (posterUrl && !isSafeHttpUrl(posterUrl)) {
    errorEl.textContent = 'A URL do pôster deve começar com https:// ou http://.';
    errorEl.classList.remove('hidden');
    return;
  }

  const backdropUrl = $('fieldBackdropUrl').value.trim();
  if (backdropUrl && !isSafeHttpUrl(backdropUrl)) {
    errorEl.textContent = 'A URL do backdrop deve começar com https:// ou http://.';
    errorEl.classList.remove('hidden');
    return;
  }

  const yearStr = $('fieldYear').value.trim();
  let releaseYear = null;
  if (yearStr) {
    const yr = Number.parseInt(yearStr, 10);
    if (!Number.isFinite(yr) || yr < 1880 || yr > 2100) {
      errorEl.textContent = 'Ano inválido (use um valor entre 1880 e 2100).';
      errorEl.classList.remove('hidden');
      return;
    }
    releaseYear = yr;
  }

  const runStr = $('fieldRuntime').value.trim();
  let runtimeMinutes = null;
  if (runStr) {
    const rt = Number.parseInt(runStr, 10);
    if (!Number.isFinite(rt) || rt <= 0 || rt > 1000) {
      errorEl.textContent = 'Duração inválida (use entre 1 e 1000 minutos).';
      errorEl.classList.remove('hidden');
      return;
    }
    runtimeMinutes = rt;
  }

  const imdbIdRaw = $('fieldImdbId').value.trim();
  const imdbId = sanitizeImdbId(imdbIdRaw);
  if (imdbIdRaw && !imdbId) {
    errorEl.textContent = 'ID do IMDb inválido (use tt seguido de números, ex.: tt0111161).';
    errorEl.classList.remove('hidden');
    $('fieldImdbId').focus();
    return;
  }

  const imdbRatingParsed = parseOptionalImdbRating($('fieldImdbRating').value);
  if (!imdbRatingParsed.ok) {
    errorEl.textContent = imdbRatingParsed.error;
    errorEl.classList.remove('hidden');
    $('fieldImdbRating').focus();
    return;
  }

  const payload = {
    title,
    original_title: $('fieldOriginalTitle').value.trim(),
    release_year: releaseYear,
    watched_date: $('fieldWatchedDate').value || null,
    runtime_minutes: runtimeMinutes,
    director: $('fieldDirector').value.trim(),
    genres: $('fieldGenres').value.trim(),
    poster_url: posterUrl,
    backdrop_url: backdropUrl,
    synopsis: $('fieldSynopsis').value.trim(),
    external_source: ['manual', 'tmdb', 'omdb'].includes($('fieldExternalSource').value)
      ? $('fieldExternalSource').value
      : 'manual',
    external_id: $('fieldExternalId').value.trim(),
    has_spoilers: $('fieldHasSpoilers').checked,
    review_text: $('fieldReview').value.trim(),
    notes_personal: $('notesPersonal').value.trim(),
    imdb_id: imdbId,
    imdb_rating: imdbRatingParsed.value,
  };

  for (const c of TECHNICAL_CRITERIA) {
    const parsed = parseDecimalInput($(c.scoreInputId).value, 1, c.label);
    if (!parsed.ok) {
      errorEl.textContent = parsed.error;
      errorEl.classList.remove('hidden');
      $(c.scoreInputId).focus();
      return;
    }
    payload[c.scoreField] = parsed.value;
    payload[c.notesField] = $(c.notesInputId).value.trim();
  }

  const pParsed = parseDecimalInput($('scorePersonal').value, 5, 'Gosto Pessoal');
  if (!pParsed.ok) {
    errorEl.textContent = pParsed.error;
    errorEl.classList.remove('hidden');
    $('scorePersonal').focus();
    return;
  }
  payload.score_personal = pParsed.value;

  const movieId = $('fieldMovieId').value.trim();
  const saveBtn = $('saveMovieBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Salvando...';

  try {
    let saved;
    if (movieId) {
      saved = await updateMovie(movieId, payload);
      const idx = state.movies.findIndex((m) => m.id === movieId);
      if (idx >= 0) state.movies[idx] = saved;
      showToast('Análise atualizada com sucesso.', 'success');
    } else {
      saved = await createMovie(payload);
      state.movies.unshift(saved);
      showToast('Análise registrada no BMDb.', 'success');
    }

    state.formInitialSnapshot = getFormSnapshot();
    closeModal('editorModal');
    applyFiltersAndRender();
    if (saved?.id) {
      openReaderView(saved.id);
    }
  } catch (err) {
    errorEl.textContent = `Não foi possível salvar: ${err.message}`;
    errorEl.classList.remove('hidden');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salvar análise';
  }
}

async function handleDeleteCurrentMovie() {
  const movie = state.movies.find((m) => m.id === state.selectedMovieId);
  if (!movie) return;

  const confirmed = await showConfirmModal(
    'Excluir análise',
    `Tem certeza que deseja excluir definitivamente "${movie.title}"? Essa ação não pode ser desfeita.`,
    'Excluir',
    true
  );
  if (!confirmed) return;

  try {
    await deleteMovie(movie.id);
    state.movies = state.movies.filter((m) => m.id !== movie.id);
    applyFiltersAndRender();
    showCollectionView();
    showToast('Análise excluída.', 'info');
  } catch (err) {
    showToast(`Erro ao excluir: ${err.message}`, 'error');
  }
}

/* -------------------- Eventos & Inicialização -------------------- */
function bindEvents() {
  $('brandHomeBtn').addEventListener('click', showCollectionView);
  $('backToCollectionBtn').addEventListener('click', showCollectionView);

  $('themeToggleBtn').addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  $('editorBtn').addEventListener('click', () => {
    if (state.session) {
      syncSettingsForm();
      $('settingsStatus').classList.add('hidden');
      $('importStatus').classList.add('hidden');
      openModal('settingsModal');
    } else {
      $('loginError').classList.add('hidden');
      openModal('loginModal');
      $('loginEmail').focus();
    }
  });

  $('newMovieBtn').addEventListener('click', () => openMovieEditor(null));
  $('emptyAddBtn').addEventListener('click', () => openMovieEditor(null));
  $('settingsBtn').addEventListener('click', () => {
    syncSettingsForm();
    $('settingsStatus').classList.add('hidden');
    $('importStatus').classList.add('hidden');
    openModal('settingsModal');
  });

  // Busca, filtro, ordenação, grade/lista
  $('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    $('clearSearchBtn').classList.toggle('hidden', !state.searchQuery);
    applyFiltersAndRender();
  });
  $('clearSearchBtn').addEventListener('click', () => {
    state.searchQuery = '';
    $('searchInput').value = '';
    $('clearSearchBtn').classList.add('hidden');
    applyFiltersAndRender();
    $('searchInput').focus();
  });
  $('scoreFilter').addEventListener('change', (e) => {
    state.scoreFilter = e.target.value;
    applyFiltersAndRender();
  });
  $('sortSelect').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    applyFiltersAndRender();
  });
  $('viewGridBtn').addEventListener('click', () => applyViewMode('grid'));
  $('viewListBtn').addEventListener('click', () => applyViewMode('list'));
  $('retryLoadBtn').addEventListener('click', loadMovies);

  // Abrir análise clicando no card ou linha
  $('moviesContainer').addEventListener('click', (e) => {
    const target = e.target.closest('[data-movie-id]');
    if (target) openReaderView(target.dataset.movieId);
  });

  // Ações da leitura
  $('copyReviewBtn').addEventListener('click', copyCurrentReview);
  $('exportTxtBtn').addEventListener('click', exportCurrentTxt);
  $('printReviewBtn').addEventListener('click', () => window.print());
  $('readerEditBtn').addEventListener('click', () => {
    const movie = state.movies.find((m) => m.id === state.selectedMovieId);
    if (movie) openMovieEditor(movie);
  });
  $('readerDeleteBtn').addEventListener('click', handleDeleteCurrentMovie);

  // Backup JSON
  $('exportJsonBtn').addEventListener('click', exportBackupJson);
  $('settingsExportJsonBtn').addEventListener('click', exportBackupJson);
  $('importJsonFile').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleImportJsonFile(file);
    e.target.value = '';
  });

  // Login modal
  $('closeLoginModalBtn').addEventListener('click', () => {
    $('loginPassword').value = '';
    closeModal('loginModal');
  });
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('loginError');
    errEl.classList.add('hidden');
    const email = $('loginEmail').value.trim();
    const password = $('loginPassword').value;

    if (!email || !password) {
      errEl.textContent = 'Preencha e-mail e senha.';
      errEl.classList.remove('hidden');
      return;
    }

    const btn = $('loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Entrando...';
    try {
      await signIn(email, password);
      $('loginPassword').value = '';
      closeModal('loginModal');
      showToast('Modo editor liberado.', 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }
  });

  // Editor modal
  $('closeEditorModalBtn').addEventListener('click', attemptCloseEditorModal);
  $('cancelEditorBtn').addEventListener('click', attemptCloseEditorModal);
  $('movieForm').addEventListener('submit', handleMovieFormSubmit);

  $('fieldPosterUrl').addEventListener('input', refreshFormPosterPreview);
  $('fieldTitle').addEventListener('input', refreshFormPosterPreview);
  $('fieldYear').addEventListener('input', refreshFormPosterPreview);

  for (const c of TECHNICAL_CRITERIA) {
    $(c.scoreInputId).addEventListener('input', updateLiveScores);
  }
  $('scorePersonal').addEventListener('input', updateLiveScores);

  // Busca na API dentro do formulário
  $('apiProviderSelect').addEventListener('change', updateApiKeyWarning);
  $('openSettingsFromFormBtn').addEventListener('click', () => {
    syncSettingsForm();
    openModal('settingsModal');
  });
  $('apiSearchBtn').addEventListener('click', runApiSearch);
  $('apiSearchQuery').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runApiSearch();
    }
  });
  $('apiSearchResults').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-external-id]');
    if (!btn) return;
    fetchApiDetailsAndFill(btn.dataset.provider, btn.dataset.externalId);
  });

  // Settings modal
  $('closeSettingsModalBtn').addEventListener('click', () => closeModal('settingsModal'));
  $('logoutBtn').addEventListener('click', signOut);

  for (const toggleBtn of document.querySelectorAll('.btn-secret-toggle')) {
    toggleBtn.addEventListener('click', () => {
      const input = $(toggleBtn.dataset.target);
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      toggleBtn.textContent = isHidden ? 'Ocultar' : 'Mostrar';
    });
  }

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = $('settingsStatus');
    statusEl.classList.add('hidden');
    const btn = $('saveSettingsBtn');
    btn.disabled = true;

    try {
      await saveUserSettingsToDb({
        preferred_api: $('settingPreferredApi').value === 'omdb' ? 'omdb' : 'tmdb',
        tmdb_api_key: $('settingTmdbKey').value.trim(),
        omdb_api_key: $('settingOmdbKey').value.trim(),
      });
      $('apiProviderSelect').value = state.settings.preferred_api;
      updateApiKeyWarning();
      statusEl.textContent = 'Chaves salvas com segurança em user_settings.';
      statusEl.classList.remove('hidden');
      showToast('Configurações salvas.', 'success');
    } catch (err) {
      statusEl.textContent = `Erro: ${err.message}`;
      statusEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  $('clearKeysBtn').addEventListener('click', async () => {
    const ok = await showConfirmModal(
      'Remover chaves da API',
      'Deseja limpar as chaves TMDb e OMDb salvas em user_settings?',
      'Limpar',
      true
    );
    if (!ok) return;
    $('settingTmdbKey').value = '';
    $('settingOmdbKey').value = '';
    try {
      await saveUserSettingsToDb({
        preferred_api: $('settingPreferredApi').value === 'omdb' ? 'omdb' : 'tmdb',
        tmdb_api_key: '',
        omdb_api_key: '',
      });
      updateApiKeyWarning();
      $('settingsStatus').textContent = 'Chaves removidas.';
      $('settingsStatus').classList.remove('hidden');
    } catch (err) {
      showToast(`Erro ao limpar: ${err.message}`, 'error');
    }
  });

  // Confirmação modal
  $('confirmCancelBtn').addEventListener('click', () => resolveConfirm(false));
  $('confirmOkBtn').addEventListener('click', () => resolveConfirm(true));

  // Fechar clicando fora (apenas Login / Settings / Confirm — não fecha formulário de análise acidentalmente)
  $('loginModal').addEventListener('click', (e) => {
    if (e.target === $('loginModal')) {
      $('loginPassword').value = '';
      closeModal('loginModal');
    }
  });
  $('settingsModal').addEventListener('click', (e) => {
    if (e.target === $('settingsModal')) closeModal('settingsModal');
  });
  $('confirmModal').addEventListener('click', (e) => {
    if (e.target === $('confirmModal')) resolveConfirm(false);
  });

  // Tecla Esc fecha o modal mais acima
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('confirmModal').classList.contains('hidden')) {
      resolveConfirm(false);
    } else if (!$('settingsModal').classList.contains('hidden')) {
      closeModal('settingsModal');
    } else if (!$('loginModal').classList.contains('hidden')) {
      $('loginPassword').value = '';
      closeModal('loginModal');
    } else if (!$('editorModal').classList.contains('hidden')) {
      attemptCloseEditorModal();
    }
  });

  // Navegação por hash (#filme=UUID)
  window.addEventListener('hashchange', () => {
    const match = /^#filme=(.+)$/.exec(window.location.hash);
    if (match) {
      openReaderView(decodeURIComponent(match[1]));
    } else {
      showCollectionView();
    }
  });
}

async function init() {
  loadPreferences();
  applyViewMode(state.viewMode);
  loadStoredSession();
  updateEditorUiState();
  bindEvents();

  const hashMatch = /^#filme=(.+)$/.exec(window.location.hash);
  if (hashMatch) {
    state.selectedMovieId = decodeURIComponent(hashMatch[1]);
  }

  if (state.session && isSupabaseConfigured()) {
    const token = await getValidAccessToken();
    if (token) {
      await loadUserSettings();
    }
  }

  await loadMovies();
}

document.addEventListener('DOMContentLoaded', init);