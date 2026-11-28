import { supabase } from './supabaseClient.js';

const DEFAULT_CATEGORIES = ['École', 'Personnel'];

const CATEGORY_PALETTE = [
    '#6366f1',
    '#34d399',
    '#fbbf24',
    '#7dd3fc',
    '#f472b6',
    '#c084fc',
];

const state = {
    profileId: null,
    customCategories: [...DEFAULT_CATEGORIES],
    goals: [],
    deadlines: [],
    activeTimeline: 'upcoming', // 'upcoming' | 'past' | 'completed' | 'all'
    categoryFilter: 'all'
};

const dom = {
    list: document.getElementById('deadlines-list'),
    timelineTabs: document.querySelectorAll('.timeline-tab'),
    categoryFilterBar: document.getElementById('category-filter-bar'),
    countUpcoming: document.getElementById('count-upcoming'),
    countCompleted: document.getElementById('count-completed'),
    countAll: document.getElementById('count-all'),
    openModalBtn: document.getElementById('open-deadline-modal-btn'),
    modal: document.getElementById('deadline-modal'),
    modalTitle: document.getElementById('deadline-modal-title'),
    closeModalBtn: document.getElementById('close-deadline-modal-btn'),
    cancelModalBtn: document.getElementById('cancel-deadline-modal-btn'),
    form: document.getElementById('deadline-form'),
    idInput: document.getElementById('deadline-id-input'),
    titleInput: document.getElementById('deadline-title-input'),
    dateInput: document.getElementById('deadline-date-input'),
    categorySelect: document.getElementById('deadline-category-select'),
    goalSelect: document.getElementById('deadline-goal-select'),
    descInput: document.getElementById('deadline-desc-input')
};

function getCategoryBadgeInfo(category) {
    const raw = (category || 'École').trim();
    const lower = raw.toLowerCase();

    if (lower === 'school' || lower === 'école') {
        return { label: 'École', cssClass: 'school' };
    }
    if (lower === 'personal' || lower === 'perso' || lower === 'personnel') {
        return { label: 'Personnel', cssClass: 'perso' };
    }
    return { label: raw, cssClass: 'custom' };
}

function getOrderedCategories(customCategories, items = []) {
    const ordered = [];
    const addCategory = (cat) => {
        const label = getCategoryBadgeInfo(String(cat || '')).label;
        if (label && !ordered.some(c => c.toLowerCase() === label.toLowerCase())) {
            ordered.push(label);
        }
    };

    if (Array.isArray(customCategories)) {
        customCategories.forEach(addCategory);
    }
    items.forEach(item => addCategory(item.category));

    if (ordered.length === 0) {
        ordered.push(...DEFAULT_CATEGORIES);
    }

    return ordered;
}

function buildCategoryColorMap(orderedCategories) {
    const colorMap = new Map();
    orderedCategories.forEach((label, idx) => {
        colorMap.set(
            label.toLowerCase(),
            CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]
        );
    });
    return colorMap;
}

function renderCategorySelect(customCategories, items = [], preferredCategory = null) {
    if (!dom.categorySelect) return;

    const categories = getOrderedCategories(customCategories, items);
    const currentValue = preferredCategory || dom.categorySelect.value;

    dom.categorySelect.innerHTML = categories
        .map(cat => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`)
        .join('');

    if (currentValue) {
        const matched = categories.find(
            c => c.toLowerCase() === String(currentValue).trim().toLowerCase()
        );
        dom.categorySelect.value = matched || categories[0] || 'École';
    } else {
        dom.categorySelect.value = categories[0] || 'École';
    }
}

function renderCategoryFilterChips(customCategories, activeFilter, items = []) {
    const categories = getOrderedCategories(customCategories, items);
    renderCategorySelect(customCategories, items);

    const filterBar = dom.categoryFilterBar;
    if (!filterBar) return;

    const normalizedActive = (activeFilter || 'all').toLowerCase();
    const isFilterStillValid =
        normalizedActive === 'all' ||
        categories.some(c => c.toLowerCase() === normalizedActive);
    const effectiveActive = isFilterStillValid ? normalizedActive : 'all';
    state.categoryFilter = effectiveActive;

    filterBar.innerHTML = [
        `<button type="button" class="filter-chip ${effectiveActive === 'all' ? 'active' : ''}" data-filter="all">Toutes</button>`,
        ...categories.map(cat => {
            const isActive = effectiveActive === cat.toLowerCase();
            return `<button type="button" class="filter-chip ${isActive ? 'active' : ''}" data-filter="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`;
        })
    ].join('');
}

// Helpers de date (YYYY-MM-DD en fuseau local)
function getTodayIsoDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseIsoDateLocal(isoDateStr) {
    const [year, month, day] = isoDateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
}

function getDiffDaysFromToday(isoDateStr) {
    const today = parseIsoDateLocal(getTodayIsoDate());
    const target = parseIsoDateLocal(isoDateStr);
    const msPerDay = 1000 * 60 * 60 * 24;
    return Math.round((target - today) / msPerDay);
}

function formatDayNumber(isoDateStr) {
    return String(parseIsoDateLocal(isoDateStr).getDate());
}

function formatMonthShort(isoDateStr) {
    const raw = parseIsoDateLocal(isoDateStr).toLocaleDateString('fr-CA', { month: 'short' });
    return raw.replace('.', '').toUpperCase();
}

function formatFullDateFr(isoDateStr) {
    const formatted = parseIsoDateLocal(isoDateStr).toLocaleDateString('fr-CA', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function getRelativeBadgeInfo(isoDateStr) {
    const diff = getDiffDaysFromToday(isoDateStr);
    if (diff === 0) {
        return { label: "Aujourd'hui", className: 'relative-badge is-today' };
    }
    if (diff === 1) {
        return { label: 'Demain', className: 'relative-badge is-tomorrow' };
    }
    if (diff > 1) {
        return { label: `Dans ${diff} jours`, className: 'relative-badge' };
    }
    const absDays = Math.abs(diff);
    return {
        label: absDays === 1 ? 'Hier' : `Il y a ${absDays} jours`,
        className: 'relative-badge'
    };
}

function escapeHtml(text = '') {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function getStoredProfile() {
    const storedUser = localStorage.getItem('studyquest_user');
    if (!storedUser) {
        window.location.href = '../index.html';
        return null;
    }
    return JSON.parse(storedUser);
}

async function loadProfileCategories() {
    const { data, error } = await supabase
        .from('profiles')
        .select('custom_categories')
        .eq('id', state.profileId)
        .single();

    if (!error && Array.isArray(data?.custom_categories) && data.custom_categories.length > 0) {
        state.customCategories = data.custom_categories;
    } else {
        state.customCategories = [...DEFAULT_CATEGORIES];
    }
}

async function loadGoals() {
    const { data, error } = await supabase
        .from('goals')
        .select('id, title, category')
        .eq('profile_id', state.profileId)
        .order('created_at', { ascending: false });

    state.goals = !error && Array.isArray(data) ? data : [];
}

async function loadDeadlines() {
    const { data, error } = await supabase
        .from('deadlines')
        .select('*')
        .eq('profile_id', state.profileId)
        .order('due_date', { ascending: true });

    if (error) {
        console.error('Erreur lors du chargement des échéances :', error);
        dom.list.innerHTML = `<p class="page-subtitle">Impossible de charger les échéances.</p>`;
        return;
    }

    state.deadlines = data || [];
    renderCategoryFilterChips(state.customCategories, state.categoryFilter, state.deadlines);
    updateCounts();
    renderDeadlines();
}

function updateCounts() {
    const today = getTodayIsoDate();
    const upcomingCount = state.deadlines.filter(d => !d.is_done && d.due_date >= today).length;
    const pastCount = state.deadlines.filter(d => !d.is_done && d.due_date < today).length;
    const completedCount = state.deadlines.filter(d => Boolean(d.is_done)).length;
    const allCount = state.deadlines.length;

    if (dom.countUpcoming) dom.countUpcoming.textContent = upcomingCount;
    if (dom.countPast) dom.countPast.textContent = pastCount;
    if (dom.countCompleted) dom.countCompleted.textContent = completedCount;
    if (dom.countAll) dom.countAll.textContent = allCount;
}

function renderGoalSelect(selectedGoalId = '') {
    if (!dom.goalSelect) return;
    dom.goalSelect.innerHTML = `<option value="">Aucun objectif lié</option>`;
    state.goals.forEach(goal => {
        const option = document.createElement('option');
        option.value = goal.id;
        option.textContent = goal.title;
        if (goal.id === selectedGoalId) {
            option.selected = true;
        }
        dom.goalSelect.appendChild(option);
    });
}

function getFilteredDeadlines() {
    const today = getTodayIsoDate();
    const normalizedFilter = (state.categoryFilter || 'all').toLowerCase();

    return state.deadlines.filter(item => {
        const matchesTimeline =
            (state.activeTimeline === 'upcoming' && !item.is_done && item.due_date >= today) ||
            (state.activeTimeline === 'completed' && Boolean(item.is_done));

        const itemCategoryLabel = getCategoryBadgeInfo(item.category).label.toLowerCase();
        const matchesCategory =
            normalizedFilter === 'all' || itemCategoryLabel === normalizedFilter;

        return matchesTimeline && matchesCategory;
    });
}

function renderDeadlines() {
    const filtered = getFilteredDeadlines();
    const goalsMap = new Map(state.goals.map(g => [g.id, g.title]));
    const orderedCategories = getOrderedCategories(state.customCategories, state.deadlines);
    const categoryColorMap = buildCategoryColorMap(orderedCategories);

    if (filtered.length === 0) {
        dom.list.innerHTML = `
            <div class="deadline-card">
                <p class="page-subtitle">Aucune échéance à afficher pour ce filtre.</p>
            </div>
        `;
        return;
    }

    dom.list.innerHTML = filtered.map(item => {
        const badge = getRelativeBadgeInfo(item.due_date);
        const linkedGoalTitle = item.goal_id ? goalsMap.get(item.goal_id) : null;
        const catInfo = getCategoryBadgeInfo(item.category);
        const tagColor = categoryColorMap.get(catInfo.label.toLowerCase()) || CATEGORY_PALETTE[0];

        return `
            <article class="deadline-card ${item.is_done ? 'is-done' : ''}" data-id="${item.id}">
                <div class="date-box">
                    <span class="date-day">${formatDayNumber(item.due_date)}</span>
                    <span class="date-month">${formatMonthShort(item.due_date)}</span>
                </div>

                <div class="deadline-body">
                    <div class="deadline-title-row">
                        <h2 class="deadline-title">${escapeHtml(item.title)}</h2>
                        <span class="${badge.className}">${escapeHtml(badge.label)}</span>
                    </div>

                    <div class="deadline-meta">
                        <span class="full-date">${escapeHtml(formatFullDateFr(item.due_date))}</span>
                        <span
                            class="meta-badge ${catInfo.cssClass}"
                            style="color: ${tagColor}; border-color: ${tagColor}40; background-color: ${tagColor}18;"
                        >
                            ${escapeHtml(catInfo.label)}
                        </span>
                        ${
                            linkedGoalTitle
                                ? `<span class="meta-badge badge-goal">
                                       <i class="fa-regular fa-compass"></i> ${escapeHtml(linkedGoalTitle)}
                                   </span>`
                                : ''
                        }
                    </div>

                    ${
                        item.description
                            ? `<p class="deadline-desc">${escapeHtml(item.description)}</p>`
                            : ''
                    }
                </div>

                <div class="deadline-actions">
                    <label class="treated-control">
                        <input
                            type="checkbox"
                            class="treated-checkbox"
                            ${item.is_done ? 'checked' : ''}
                        >
                        <span>Traitée</span>
                    </label>
                    <button
                        type="button"
                        class="icon-action-btn edit-deadline-btn"
                        title="Modifier"
                        aria-label="Modifier"
                    >
                        <i class="fa-solid fa-pencil"></i>
                    </button>
                    <button
                        type="button"
                        class="icon-action-btn delete-deadline-btn"
                        title="Supprimer"
                        aria-label="Supprimer"
                    >
                        <i class="fa-regular fa-trash-can"></i>
                    </button>
                </div>
            </article>
        `;
    }).join('');
}

function openModal(deadline = null) {
    dom.form.reset();
    renderGoalSelect(deadline?.goal_id || '');

    if (deadline) {
        dom.modalTitle.textContent = "Modifier l'échéance";
        dom.idInput.value = deadline.id;
        dom.titleInput.value = deadline.title;
        dom.dateInput.value = deadline.due_date;
        renderCategorySelect(state.customCategories, state.deadlines, deadline.category);
        dom.descInput.value = deadline.description || '';
    } else {
        dom.modalTitle.textContent = 'Nouvelle échéance';
        dom.idInput.value = '';
        dom.dateInput.value = getTodayIsoDate();
        renderCategorySelect(state.customCategories, state.deadlines);
    }

    dom.modal.style.display = 'flex';
    dom.titleInput.focus();
}

function closeModal() {
    dom.modal.style.display = 'none';
}

async function handleFormSubmit(event) {
    event.preventDefault();

    const id = dom.idInput.value.trim();
    const payload = {
        title: dom.titleInput.value.trim(),
        due_date: dom.dateInput.value,
        category: dom.categorySelect.value,
        goal_id: dom.goalSelect.value || null,
        description: dom.descInput.value.trim() || null
    };

    if (!payload.title || !payload.due_date) return;

    const query = id
        ? supabase
            .from('deadlines')
            .update(payload)
            .eq('id', id)
            .eq('profile_id', state.profileId)
        : supabase
            .from('deadlines')
            .insert([{ ...payload, profile_id: state.profileId }]);

    const { error } = await query;

    if (error) {
        console.error("Erreur lors de l'enregistrement de l'échéance :", error);
        return;
    }

    closeModal();
    await loadDeadlines();
}

async function handleListClick(event) {
    const card = event.target.closest('.deadline-card');
    if (!card || !card.dataset.id) return;

    const id = card.dataset.id;
    const deadline = state.deadlines.find(d => d.id === id);
    if (!deadline) return;

    if (event.target.classList.contains('treated-checkbox')) {
        const isDone = event.target.checked;
        const { error } = await supabase
            .from('deadlines')
            .update({ is_done: isDone })
            .eq('id', id)
            .eq('profile_id', state.profileId);

        if (!error) {
            deadline.is_done = isDone;
            updateCounts();
            renderDeadlines();
        }
        return;
    }

    if (event.target.closest('.edit-deadline-btn')) {
        openModal(deadline);
        return;
    }

    if (event.target.closest('.delete-deadline-btn')) {
        const { error } = await supabase
            .from('deadlines')
            .delete()
            .eq('id', id)
            .eq('profile_id', state.profileId);

        if (!error) {
            state.deadlines = state.deadlines.filter(d => d.id !== id);
            updateCounts();
            renderDeadlines();
        }
    }
}

function bindEvents() {
    dom.timelineTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            dom.timelineTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.activeTimeline = tab.dataset.timeline;
            renderDeadlines();
        });
    });

    dom.categoryFilterBar?.addEventListener('click', event => {
        const chip = event.target.closest('.filter-chip');
        if (!chip) return;

        dom.categoryFilterBar.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.categoryFilter = chip.dataset.filter || 'all';
        renderDeadlines();
    });

    dom.openModalBtn?.addEventListener('click', () => openModal());
    dom.closeModalBtn?.addEventListener('click', closeModal);
    dom.cancelModalBtn?.addEventListener('click', closeModal);
    dom.modal?.addEventListener('click', event => {
        if (event.target === dom.modal) closeModal();
    });

    dom.form?.addEventListener('submit', handleFormSubmit);
    dom.list?.addEventListener('click', handleListClick);
}

async function init() {
    bindEvents();
    const localUser = getStoredProfile();
    if (!localUser?.id) return;

    state.profileId = localUser.id;
    await loadProfileCategories();
    renderCategoryFilterChips(state.customCategories, state.categoryFilter, []);
    await Promise.all([loadGoals(), loadDeadlines()]);
}

init();