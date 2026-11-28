import { supabase } from './supabaseClient.js';
import {
    generateId,
    escapeHtml,
    normalizePhaseTitle,
    loadLocalTagsMap,
    saveLocalTagsMap,
    getLocalPhasesBundle,
    saveLocalPhasesBundle
} from './utils.js';

// ============================================================================
// Configuration et état global
// ============================================================================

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
    phases: [],
    steps: [],
    deadlines: [],
    localTagsByGoalId: {},
    activeStatus: 'in_progress', // 'in_progress' | 'completed'
    categoryFilter: 'all',
    selectedGoalId: null,
    addingStepForPhaseId: null,
    isAddingPhase: false,
    isSubmitting: false,
    hasDbPhases: false,
    hasDbSteps: false
};

// ============================================================================
// Références DOM
// ============================================================================

const dom = {
    splitLayout: document.querySelector('.goals-split-layout'),
    list: document.getElementById('goals-list'),
    detailPanel: document.getElementById('goal-detail-panel'),
    detailTitle: document.getElementById('detail-goal-title'),
    detailCategory: document.getElementById('detail-goal-category'),
    detailStatusBadge: document.getElementById('detail-goal-status-badge'),
    detailDate: document.getElementById('detail-goal-date'),
    detailDescription: document.getElementById('detail-goal-description'),
    detailTags: document.getElementById('detail-goal-tags'),
    detailPercent: document.getElementById('detail-goal-percent'),
    detailStepsCount: document.getElementById('detail-goal-steps-count'),
    detailProgressBar: document.getElementById('detail-goal-progress-bar'),
    feedbackBanner: document.getElementById('goals-feedback-banner'),
    toggleCompleteDetailBtn: document.getElementById('toggle-complete-goal-btn'),
    editDetailBtn: document.getElementById('edit-goal-btn'),
    deleteDetailBtn: document.getElementById('delete-goal-btn'),
    phasesContainer: document.getElementById('phases-container'),
    statusTabs: document.querySelectorAll('.status-tab, .timeline-tab'),
    categoryFilterBar: document.getElementById('category-filter-bar'),
    countInProgress: document.getElementById('count-in-progress'),
    countCompleted: document.getElementById('count-completed'),
    openModalBtn: document.getElementById('open-goal-modal-btn'),
    modal: document.getElementById('goal-modal'),
    modalTitle: document.getElementById('goal-modal-title'),
    closeModalBtn: document.getElementById('close-goal-modal-btn'),
    cancelModalBtn: document.getElementById('cancel-goal-modal-btn'),
    saveBtn: document.getElementById('save-goal-btn'),
    form: document.getElementById('goal-form'),
    idInput: document.getElementById('goal-id-input'),
    titleInput: document.getElementById('goal-title-input'),
    categorySelect: document.getElementById('goal-category-select'),
    targetDateInput: document.getElementById('goal-target-date-input'),
    progressInput: document.getElementById('goal-progress-input'),
    descInput: document.getElementById('goal-description-input') || document.getElementById('goal-desc-input'),
    tagsInput: document.getElementById('goal-tags-input')
};

// ============================================================================
// Messages d'erreur et feedback
// ============================================================================

function showFeedback(message) {
    if (!dom.feedbackBanner) return;
    dom.feedbackBanner.textContent = message || '';
    dom.feedbackBanner.style.display = message ? 'block' : 'none';
}

function clearFeedback() {
    showFeedback('');
}

function setGoalLocalTags(goalId, tags) {
    if (!goalId) return;
    if (tags.length > 0) {
        state.localTagsByGoalId[String(goalId)] = tags;
    } else {
        delete state.localTagsByGoalId[String(goalId)];
    }
    saveLocalTagsMap(state.localTagsByGoalId);
}

function persistLocalPhasesAndSteps() {
    saveLocalPhasesBundle(state.phases, state.steps);
}

function getFormErrorBox() {
    if (!dom.form) return null;
    let box = dom.form.querySelector('.form-error-message');
    if (!box) {
        box = document.createElement('p');
        box.className = 'form-error-message';
        box.style.color = '#f87171';
        box.style.fontSize = '0.85rem';
        box.style.margin = '8px 0 0';
        box.style.display = 'none';
        const actions = dom.form.querySelector('.modal-actions');
        if (actions) {
            dom.form.insertBefore(box, actions);
        } else {
            dom.form.appendChild(box);
        }
    }
    return box;
}

function showFormError(message) {
    const box = getFormErrorBox();
    if (!box) return;
    box.textContent = message;
    box.style.display = message ? 'block' : 'none';
}

function clearFormError() {
    showFormError('');
}

// ============================================================================
// Catégories et filtres
// ============================================================================

function getCategoryBadgeInfo(category) {
    const raw = (category || 'École').trim();
    const lower = raw.toLowerCase();

    if (lower === 'school' || lower === 'école') {
        return { label: 'École', cssClass: 'badge-school' };
    }
    if (lower === 'personal' || lower === 'perso' || lower === 'personnel') {
        return { label: 'Personnel', cssClass: 'badge-personal' };
    }
    return { label: raw, cssClass: 'badge-custom' };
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

function getGoalPhases(goalId) {
    return state.phases
        .filter(p => String(p.goal_id) === String(goalId))
        .sort((a, b) => (a.position ?? a.order_index ?? 0) - (b.position ?? b.order_index ?? 0));
}

function getPhaseSteps(phaseId) {
    return state.steps
        .filter(s => String(s.phase_id) === String(phaseId))
        .sort((a, b) => (a.position ?? a.order_index ?? 0) - (b.position ?? b.order_index ?? 0));
}

function isStepCompleted(step) {
    return Boolean(step.is_completed ?? step.completed ?? step.is_done);
}

function getGoalStepsStats(goalId) {
    const phases = getGoalPhases(goalId);
    const phaseIds = new Set(phases.map(p => String(p.id)));
    const goalSteps = state.steps.filter(s => phaseIds.has(String(s.phase_id)));

    if (goalSteps.length > 0) {
        const doneCount = goalSteps.filter(isStepCompleted).length;
        return {
            doneCount,
            totalCount: goalSteps.length,
            percent: Math.round((doneCount / goalSteps.length) * 100),
            hasSteps: true
        };
    }

    return {
        doneCount: 0,
        totalCount: 0,
        percent: 0,
        hasSteps: false
    };
}

// L'état "terminé" est volontaire pour permettre l'ajout de phases même à 100 % des étapes
function isGoalCompleted(goal) {
    return goal.status === 'completed' || Boolean(goal.is_completed);
}

function getGoalProgressStats(goal) {
    const stepStats = getGoalStepsStats(goal.id);
    if (stepStats.hasSteps) {
        return {
            percent: stepStats.percent,
            doneCount: stepStats.doneCount,
            totalCount: stepStats.totalCount,
            mode: 'steps'
        };
    }

    const linked = state.deadlines.filter(d => String(d.goal_id) === String(goal.id));
    if (linked.length > 0) {
        const doneCount = linked.filter(d => Boolean(d.is_done)).length;
        return {
            percent: Math.round((doneCount / linked.length) * 100),
            doneCount,
            totalCount: linked.length,
            mode: 'deadlines'
        };
    }

    const rawProgress = Number(goal.progress);
    const percent = !Number.isNaN(rawProgress) ? Math.max(0, Math.min(100, rawProgress)) : 0;

    return {
        percent,
        doneCount: 0,
        totalCount: 0,
        mode: 'none'
    };
}

function formatRelativeTargetDate(isoDateStr) {
    if (!isoDateStr) return '';
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDateStr).trim());
    if (!match) return String(isoDateStr);

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const target = new Date(year, month - 1, day);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

    const formattedDate = target.toLocaleDateString('fr-CA', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });

    if (diffDays === 0) return `${formattedDate} · aujourd'hui`;
    if (diffDays === 1) return `${formattedDate} · demain`;
    if (diffDays > 1) return `${formattedDate} · dans ${diffDays} jours`;
    const absDays = Math.abs(diffDays);
    return `${formattedDate} · il y a ${absDays} ${absDays === 1 ? 'jour' : 'jours'}`;
}

function parseTagsValue(tags) {
    if (Array.isArray(tags)) {
        return tags.map(t => String(t).trim()).filter(Boolean);
    }
    if (typeof tags === 'string') {
        const trimmed = tags.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    return parsed.map(t => String(t).trim()).filter(Boolean);
                }
            } catch {
                // Repli sur le découpage par virgule
            }
        }
        return trimmed.split(',').map(t => t.trim()).filter(Boolean);
    }
    return [];
}

function getGoalTags(goal) {
    const dbTags = parseTagsValue(goal?.tags ?? goal?.stack ?? []);
    if (dbTags.length > 0) return dbTags;
    const localTags = state.localTagsByGoalId[String(goal?.id)];
    return Array.isArray(localTags) ? localTags : [];
}

// ============================================================================
// Chargement des données depuis Supabase
// ============================================================================

function getStoredProfile() {
    const storedUser = localStorage.getItem('studyquest_user');
    if (!storedUser) {
        window.location.href = '../index.html';
        return null;
    }

    try {
        return JSON.parse(storedUser);
    } catch (err) {
        console.error('Profil local invalide :', err);
        localStorage.removeItem('studyquest_user');
        window.location.href = '../index.html';
        return null;
    }
}

async function loadProfileCategories() {
    const { data, error } = await supabase
        .from('profiles')
        .select('custom_categories')
        .eq('id', state.profileId)
        .maybeSingle();

    if (!error && Array.isArray(data?.custom_categories) && data.custom_categories.length > 0) {
        state.customCategories = data.custom_categories;
    } else {
        state.customCategories = [...DEFAULT_CATEGORIES];
    }
}

async function loadDeadlinesForGoals() {
    const { data, error } = await supabase
        .from('deadlines')
        .select('id, goal_id, is_done')
        .eq('profile_id', state.profileId);

    state.deadlines = !error && Array.isArray(data) ? data : [];
}

async function loadPhasesAndSteps() {
    const localBundle = getLocalPhasesBundle();

    const { data: phasesData, error: phasesError } = await supabase
        .from('goal_phases')
        .select('*')
        .eq('profile_id', state.profileId);

    if (!phasesError && Array.isArray(phasesData)) {
        state.hasDbPhases = true;
        state.phases = phasesData;
    } else {
        state.hasDbPhases = false;
        state.phases = localBundle.phases.filter(p => String(p.profile_id) === String(state.profileId));
    }

    const phaseIds = state.phases.map(p => p.id);
    if (phaseIds.length > 0) {
        const { data: stepsData, error: stepsError } = await supabase
            .from('goal_steps')
            .select('*')
            .in('phase_id', phaseIds);

        if (!stepsError && Array.isArray(stepsData)) {
            state.hasDbSteps = true;
            state.steps = stepsData;
        } else {
            state.hasDbSteps = false;
            const localPhaseIds = new Set(state.phases.map(p => String(p.id)));
            state.steps = localBundle.steps.filter(s => localPhaseIds.has(String(s.phase_id)));
        }
    } else {
        state.hasDbSteps = true;
        state.steps = [];
    }

    if (!state.hasDbPhases || !state.hasDbSteps) {
        persistLocalPhasesAndSteps();
    }
}

async function loadGoals() {
    clearFeedback();
    const { data, error } = await supabase
        .from('goals')
        .select('*')
        .eq('profile_id', state.profileId)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('Erreur lors du chargement des objectifs :', error);
        if (dom.detailPanel) {
            dom.detailPanel.style.display = 'none';
        }
        dom.splitLayout?.classList.add('is-empty');
        if (dom.list) {
            dom.list.innerHTML = `<p class="page-subtitle">Impossible de charger les objectifs.</p>`;
        }
        return;
    }

    state.goals = data || [];
    state.localTagsByGoalId = loadLocalTagsMap();
    await loadPhasesAndSteps();
    renderCategoryFilterChips(state.customCategories, state.categoryFilter, state.goals);
    updateCounts();
    renderGoals();
}

// ============================================================================
// Rendu et mise à jour de l'interface
// ============================================================================

function updateCounts() {
    const inProgressCount = state.goals.filter(g => !isGoalCompleted(g)).length;
    const completedCount = state.goals.filter(g => isGoalCompleted(g)).length;

    if (dom.countInProgress) dom.countInProgress.textContent = inProgressCount;
    if (dom.countCompleted) dom.countCompleted.textContent = completedCount;
}

function getFilteredGoals() {
    const normalizedFilter = (state.categoryFilter || 'all').toLowerCase();

    return state.goals.filter(goal => {
        const completed = isGoalCompleted(goal);
        const matchesStatus =
            (state.activeStatus === 'in_progress' && !completed) ||
            (state.activeStatus === 'completed' && completed);

        const goalCategoryLabel = getCategoryBadgeInfo(goal.category).label.toLowerCase();
        const matchesCategory =
            normalizedFilter === 'all' || goalCategoryLabel === normalizedFilter;

        return matchesStatus && matchesCategory;
    });
}

function renderEmptyGoalsState() {
    state.selectedGoalId = null;
    state.addingStepForPhaseId = null;
    state.isAddingPhase = false;

    if (dom.detailPanel) {
        dom.detailPanel.style.display = 'none';
    }
    if (dom.phasesContainer) {
        dom.phasesContainer.innerHTML = '';
    }
    dom.splitLayout?.classList.add('is-empty');

    if (!dom.list) return;

    const isCompletedTab = state.activeStatus === 'completed';
    const titleText = isCompletedTab
        ? 'Aucun objectif terminé'
        : 'Aucun objectif pour le moment';
    const descText = isCompletedTab
        ? 'Les objectifs marqués comme complétés apparaîtront ici.'
        : 'Utilise le bouton « + Nouvel objectif » en haut à droite pour en créer un.';

    dom.list.innerHTML = `
        <div class="empty-goals-state">
            <i class="fa-solid fa-bullseye"></i>
            <h3>${escapeHtml(titleText)}</h3>
            <p>${escapeHtml(descText)}</p>
        </div>
    `;
}

function renderPhasesForGoal(goal) {
    if (!dom.phasesContainer) return;

    const phases = getGoalPhases(goal.id);

    const phasesHtml = phases.map((phase, idx) => {
        const steps = getPhaseSteps(phase.id);
        const doneCount = steps.filter(isStepCompleted).length;
        const totalCount = steps.length;
        const isPhaseDone = totalCount > 0 && doneCount === totalCount;
        const phaseTitle = phase.title || phase.name || `Phase ${idx + 1}`;
        const isAddingHere = String(state.addingStepForPhaseId) === String(phase.id);

        const stepsHtml = steps.map(step => {
            const done = isStepCompleted(step);
            const stepLabel = step.title || step.text || step.name || '';
            return `
                <div class="step-row ${done ? 'is-completed' : ''}" data-step-id="${step.id}" data-phase-id="${phase.id}">
                    <label class="step-check-label">
                        <input
                            type="checkbox"
                            class="step-checkbox"
                            ${done ? 'checked' : ''}
                        >
                        <span class="step-text">${escapeHtml(stepLabel)}</span>
                    </label>
                    <div class="step-row-actions">
                        <button
                            type="button"
                            class="icon-action-btn edit-step-btn"
                            title="Modifier l'étape"
                            aria-label="Modifier l'étape"
                        >
                            <i class="fa-solid fa-pencil"></i>
                        </button>
                        <button
                            type="button"
                            class="icon-action-btn delete-step-btn"
                            title="Supprimer l'étape"
                            aria-label="Supprimer l'étape"
                        >
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        const addStepAreaHtml = isAddingHere
            ? `
                <div class="inline-add-row" style="display: flex; gap: 8px; align-items: center; margin-top: 4px;">
                    <input
                        type="text"
                        class="native-select inline-step-input"
                        placeholder="Nom de la nouvelle étape (Entrée pour valider)"
                        autocomplete="off"
                    >
                    <button type="button" class="btn-create confirm-add-step-btn" data-phase-id="${phase.id}">Ajouter</button>
                    <button type="button" class="icon-action-btn cancel-inline-btn" title="Annuler">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            `
            : `
                <button type="button" class="add-step-btn" data-phase-id="${phase.id}">
                    <i class="fa-solid fa-plus"></i>
                    <span>Ajouter une étape</span>
                </button>
            `;

        return `
            <section class="phase-card" data-phase-id="${phase.id}">
                <div class="phase-header">
                    <div class="phase-heading-left">
                        <span class="phase-label">PHASE ${idx + 1}</span>
                        <h3 class="phase-title">${escapeHtml(phaseTitle)}</h3>
                    </div>
                    <div class="phase-heading-right">
                        <span class="phase-counter">${doneCount}/${totalCount}</span>
                        <span class="phase-status-pill ${isPhaseDone ? 'is-done' : ''}">
                            ${isPhaseDone ? 'Terminée' : 'En cours'}
                        </span>
                        <button
                            type="button"
                            class="icon-action-btn edit-phase-btn"
                            title="Modifier la phase"
                            aria-label="Modifier la phase"
                        >
                            <i class="fa-solid fa-pencil"></i>
                        </button>
                        <button
                            type="button"
                            class="icon-action-btn delete-phase-btn"
                            title="Supprimer la phase"
                            aria-label="Supprimer la phase"
                        >
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    </div>
                </div>

                <div class="steps-list">
                    ${stepsHtml}
                </div>

                ${addStepAreaHtml}
            </section>
        `;
    }).join('');

    const emptyPhasesPromptHtml = phases.length === 0
        ? `
            <div class="phase-card" style="text-align: center; align-items: center; gap: 10px;">
                <p class="page-subtitle" style="margin: 0;">Aucune phase pour le moment. Découpe cet objectif en étapes concrètes.</p>
            </div>
        `
        : '';

    const addPhaseAreaHtml = state.isAddingPhase
        ? `
            <div class="phase-card inline-add-phase-card" style="gap: 10px;">
                <div style="display: flex; gap: 8px; align-items: center;">
                    <input
                        type="text"
                        class="native-select inline-phase-input"
                        placeholder="Ex. : Recherche et cadrage (Entrée pour valider)"
                        autocomplete="off"
                    >
                    <button type="button" class="btn-create confirm-add-phase-btn" data-goal-id="${goal.id}">Créer la phase</button>
                    <button type="button" class="icon-action-btn cancel-inline-btn" title="Annuler">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
        `
        : `
            <div class="add-phase-bar">
                <button type="button" class="btn-create add-phase-btn" data-goal-id="${goal.id}">
                    <i class="fa-solid fa-plus"></i>
                    <span>${phases.length === 0 ? 'Ajouter une première phase' : 'Ajouter une phase'}</span>
                </button>
            </div>
        `;

    dom.phasesContainer.innerHTML = `${emptyPhasesPromptHtml}${phasesHtml}${addPhaseAreaHtml}`;

    if (state.addingStepForPhaseId) {
        dom.phasesContainer.querySelector('.inline-step-input')?.focus();
    } else if (state.isAddingPhase) {
        dom.phasesContainer.querySelector('.inline-phase-input')?.focus();
    }
}

function renderGoalDetail(goal, tagColor) {
    if (!dom.detailPanel || !goal) return;

    const stats = getGoalProgressStats(goal);
    const catInfo = getCategoryBadgeInfo(goal.category);
    const completed = isGoalCompleted(goal);

    if (dom.toggleCompleteDetailBtn) {
        dom.toggleCompleteDetailBtn.innerHTML = completed
            ? '<i class="fa-solid fa-rotate-left"></i> <span>Rouvrir</span>'
            : '<i class="fa-solid fa-check"></i> <span>Terminer</span>';
        dom.toggleCompleteDetailBtn.title = completed
            ? "Remettre l'objectif en cours"
            : "Marquer l'objectif comme terminé";
        dom.toggleCompleteDetailBtn.style.color = completed ? '#34d399' : '#d4d4d8';
        dom.toggleCompleteDetailBtn.style.borderColor = completed ? '#1d5940' : '#27272a';
    }

    if (dom.detailStatusBadge) {
        dom.detailStatusBadge.textContent = completed ? 'Terminé' : 'En cours';
        dom.detailStatusBadge.className = `phase-status-pill ${completed ? 'is-done' : ''}`;
    }

    if (dom.detailTitle) {
        dom.detailTitle.textContent = goal.title || '';
    }

    if (dom.detailCategory) {
        dom.detailCategory.textContent = catInfo.label;
        dom.detailCategory.className = `goal-card-badge ${catInfo.cssClass}`;
        dom.detailCategory.style.color = tagColor;
        dom.detailCategory.style.borderColor = `${tagColor}40`;
        dom.detailCategory.style.backgroundColor = `${tagColor}18`;
    }

    if (dom.detailDate) {
        dom.detailDate.innerHTML = goal.target_date
            ? `<i class="fa-regular fa-calendar"></i> ${escapeHtml(formatRelativeTargetDate(goal.target_date))}`
            : '';
    }

    if (dom.detailDescription) {
        dom.detailDescription.textContent = goal.description || '';
        dom.detailDescription.style.display = goal.description ? '' : 'none';
    }

    if (dom.detailTags) {
        const tags = getGoalTags(goal);
        dom.detailTags.innerHTML = tags
            .map(tag => `<span class="stack-tag">${escapeHtml(tag)}</span>`)
            .join('');
        dom.detailTags.style.display = tags.length > 0 ? 'flex' : 'none';
    }

    if (dom.detailPercent) {
        dom.detailPercent.textContent = `${stats.percent}%`;
    }

    if (dom.detailStepsCount) {
        if (stats.mode === 'steps') {
            dom.detailStepsCount.textContent = `${stats.doneCount} / ${stats.totalCount} étapes`;
        } else if (stats.mode === 'deadlines') {
            dom.detailStepsCount.textContent = `${stats.doneCount} / ${stats.totalCount} échéances`;
        } else {
            dom.detailStepsCount.textContent = '0 / 0 étapes';
        }
    }

    if (dom.detailProgressBar) {
        dom.detailProgressBar.style.width = `${stats.percent}%`;
        dom.detailProgressBar.style.backgroundColor = completed ? '#10b981' : tagColor;
    }

    renderPhasesForGoal(goal);
}

function renderGoals() {
    if (!dom.list) return;

    const filtered = getFilteredGoals();
    const orderedCategories = getOrderedCategories(state.customCategories, state.goals);
    const categoryColorMap = buildCategoryColorMap(orderedCategories);

    if (filtered.length === 0) {
        renderEmptyGoalsState();
        return;
    }

    dom.splitLayout?.classList.remove('is-empty');
    if (dom.detailPanel) {
        dom.detailPanel.style.display = '';
    }

    if (!filtered.some(g => String(g.id) === String(state.selectedGoalId))) {
        state.selectedGoalId = filtered[0].id;
    }

    dom.list.innerHTML = filtered.map(goal => {
        const completed = isGoalCompleted(goal);
        const stats = getGoalProgressStats(goal);
        const catInfo = getCategoryBadgeInfo(goal.category);
        const tagColor = categoryColorMap.get(catInfo.label.toLowerCase()) || CATEGORY_PALETTE[0];
        const isSelected = String(goal.id) === String(state.selectedGoalId);

        const counterLabel = stats.mode === 'steps'
            ? `${stats.doneCount}/${stats.totalCount} étapes`
            : (stats.mode === 'deadlines'
                ? `${stats.doneCount}/${stats.totalCount} échéances`
                : '0/0 étapes');

        return `
            <article class="goal-summary-card ${completed ? 'is-completed' : ''} ${isSelected ? 'is-selected' : ''}" data-id="${goal.id}">
                <span
                    class="goal-card-badge ${catInfo.cssClass}"
                    style="color: ${tagColor}; border-color: ${tagColor}40; background-color: ${tagColor}18;"
                >
                    ${escapeHtml(catInfo.label)}
                </span>

                <h2 class="goal-card-title">${escapeHtml(goal.title)}</h2>

                <div class="goal-card-progress-meta">
                    <span>${escapeHtml(counterLabel)}</span>
                    <span>${stats.percent}%</span>
                </div>

                <div class="mini-progress-track">
                    <div
                        class="mini-progress-fill ${completed ? 'is-complete' : ''}"
                        style="width: ${stats.percent}%; background-color: ${completed ? '#10b981' : tagColor};"
                    ></div>
                </div>
            </article>
        `;
    }).join('');

    const activeGoal = filtered.find(g => String(g.id) === String(state.selectedGoalId)) || filtered[0];
    const activeCatInfo = getCategoryBadgeInfo(activeGoal.category);
    const activeTagColor = categoryColorMap.get(activeCatInfo.label.toLowerCase()) || CATEGORY_PALETTE[0];
    renderGoalDetail(activeGoal, activeTagColor);
}

// ============================================================================
// Operations de création, modification et suppression des objectifs, phases et étapes
// ============================================================================

async function setGoalCompletionStatus(goal, completed) {
    if (!goal) return;
    clearFeedback();
    const nextStatus = completed ? 'completed' : 'in_progress';

    const { error } = await supabase
        .from('goals')
        .update({ status: nextStatus })
        .eq('id', goal.id)
        .eq('profile_id', state.profileId);

    if (!error) {
        goal.status = nextStatus;
        goal.is_completed = completed;
        updateCounts();
        renderGoals();
        return;
    }

    if (error.code === 'PGRST204') {
        const { error: fallbackError } = await supabase
            .from('goals')
            .update({ is_completed: completed })
            .eq('id', goal.id)
            .eq('profile_id', state.profileId);

        if (!fallbackError) {
            goal.is_completed = completed;
            updateCounts();
            renderGoals();
            return;
        }
    }

    console.error("Erreur lors du changement d'état de l'objectif :", error);
    showFeedback("Impossible de changer l'état de l'objectif.");
}

async function createPhaseForGoal(goalId, title) {
    const cleanTitle = normalizePhaseTitle(title);
    if (!cleanTitle) return;
    clearFeedback();

    const existingPhases = getGoalPhases(goalId);
    const nextPos = existingPhases.length;

    if (state.hasDbPhases) {
        const { data, error } = await supabase
            .from('goal_phases')
            .insert([{
                goal_id: goalId,
                profile_id: state.profileId,
                title: cleanTitle,
                position: nextPos
            }])
            .select('*')
            .single();

        if (!error && data) {
            state.phases.push(data);
            state.isAddingPhase = false;
            updateCounts();
            renderGoals();
            return;
        }
        if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
            console.error('Erreur création phase :', error);
            showFeedback("Impossible d'ajouter la phase.");
            return;
        }
        state.hasDbPhases = false;
    }

    state.phases.push({
        id: generateId('phase'),
        goal_id: goalId,
        profile_id: state.profileId,
        title: cleanTitle,
        position: nextPos
    });
    state.isAddingPhase = false;
    persistLocalPhasesAndSteps();
    updateCounts();
    renderGoals();
}

async function renamePhase(phaseId, newTitle) {
    const cleanTitle = normalizePhaseTitle(newTitle);
    if (!cleanTitle) return;
    clearFeedback();

    const phase = state.phases.find(p => String(p.id) === String(phaseId));
    if (!phase) return;

    if (state.hasDbPhases) {
        const { error } = await supabase
            .from('goal_phases')
            .update({ title: cleanTitle })
            .eq('id', phaseId)
            .eq('profile_id', state.profileId);

        if (error) {
            console.error('Erreur lors de la modification de la phase :', error);
            showFeedback("Impossible de renommer la phase.");
            return;
        }
    }

    phase.title = cleanTitle;
    if (!state.hasDbPhases) {
        persistLocalPhasesAndSteps();
    }
    renderGoals();
}

async function deletePhase(phaseId) {
    clearFeedback();
    if (state.hasDbPhases) {
        const { error } = await supabase
            .from('goal_phases')
            .delete()
            .eq('id', phaseId)
            .eq('profile_id', state.profileId);

        if (error) {
            console.error('Erreur lors de la suppression de la phase :', error);
            showFeedback("Impossible de supprimer la phase.");
            return;
        }
    }

    state.phases = state.phases.filter(p => String(p.id) !== String(phaseId));
    state.steps = state.steps.filter(s => String(s.phase_id) !== String(phaseId));
    if (String(state.addingStepForPhaseId) === String(phaseId)) {
        state.addingStepForPhaseId = null;
    }
    if (!state.hasDbPhases || !state.hasDbSteps) {
        persistLocalPhasesAndSteps();
    }
    updateCounts();
    renderGoals();
}

async function createStepInPhase(phaseId, title) {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    clearFeedback();

    const existingSteps = getPhaseSteps(phaseId);
    const nextPos = existingSteps.length;

    if (state.hasDbSteps) {
        const { data, error } = await supabase
            .from('goal_steps')
            .insert([{
                phase_id: phaseId,
                title: cleanTitle,
                is_completed: false,
                position: nextPos
            }])
            .select('*')
            .single();

        if (!error && data) {
            state.steps.push(data);
            state.addingStepForPhaseId = null;
            updateCounts();
            renderGoals();
            return;
        }
        if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
            console.error('Erreur création étape :', error);
            showFeedback("Impossible d'ajouter l'étape.");
            return;
        }
        state.hasDbSteps = false;
    }

    state.steps.push({
        id: generateId('step'),
        phase_id: phaseId,
        title: cleanTitle,
        is_completed: false,
        position: nextPos
    });
    state.addingStepForPhaseId = null;
    persistLocalPhasesAndSteps();
    updateCounts();
    renderGoals();
}

async function toggleStepCompletion(stepId, completed) {
    clearFeedback();
    const step = state.steps.find(s => String(s.id) === String(stepId));
    if (!step) return;

    if (state.hasDbSteps) {
        const { error } = await supabase
            .from('goal_steps')
            .update({ is_completed: completed })
            .eq('id', stepId);

        if (error) {
            console.error("Erreur lors de la mise à jour de l'étape :", error);
            showFeedback("Impossible de mettre à jour l'étape.");
            return;
        }
    }

    step.is_completed = completed;
    if (!state.hasDbSteps) {
        persistLocalPhasesAndSteps();
    }
    updateCounts();
    renderGoals();
}

async function renameStep(stepId, newTitle) {
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    clearFeedback();

    const step = state.steps.find(s => String(s.id) === String(stepId));
    if (!step) return;

    if (state.hasDbSteps) {
        const { error } = await supabase
            .from('goal_steps')
            .update({ title: cleanTitle })
            .eq('id', stepId);

        if (error) {
            console.error("Erreur lors de la modification de l'étape :", error);
            showFeedback("Impossible de modifier l'étape.");
            return;
        }
    }

    step.title = cleanTitle;
    if (!state.hasDbSteps) {
        persistLocalPhasesAndSteps();
    }
    renderGoals();
}

async function deleteStep(stepId) {
    clearFeedback();
    if (state.hasDbSteps) {
        const { error } = await supabase
            .from('goal_steps')
            .delete()
            .eq('id', stepId);

        if (error) {
            console.error("Erreur lors de la suppression de l'étape :", error);
            showFeedback("Impossible de supprimer l'étape.");
            return;
        }
    }

    state.steps = state.steps.filter(s => String(s.id) !== String(stepId));
    if (!state.hasDbSteps) {
        persistLocalPhasesAndSteps();
    }
    updateCounts();
    renderGoals();
}

async function deleteGoalById(id) {
    clearFeedback();
    const { error } = await supabase
        .from('goals')
        .delete()
        .eq('id', id)
        .eq('profile_id', state.profileId);

    if (!error) {
        state.goals = state.goals.filter(g => String(g.id) !== String(id));
        delete state.localTagsByGoalId[String(id)];
        saveLocalTagsMap(state.localTagsByGoalId);

        const removedPhaseIds = new Set(
            state.phases.filter(p => String(p.goal_id) === String(id)).map(p => String(p.id))
        );
        state.phases = state.phases.filter(p => String(p.goal_id) !== String(id));
        state.steps = state.steps.filter(s => !removedPhaseIds.has(String(s.phase_id)));
        if (!state.hasDbPhases || !state.hasDbSteps) {
            persistLocalPhasesAndSteps();
        }
        if (String(state.selectedGoalId) === String(id)) {
            state.selectedGoalId = null;
        }
        updateCounts();
        renderGoals();
    } else {
        console.error("Erreur lors de la suppression de l'objectif :", error);
        showFeedback("Impossible de supprimer l'objectif.");
    }
}

// ============================================================================
// Modal de création / modification d'objectif et gestion du formulaire
// ============================================================================

function openModal(goal = null) {
    if (!dom.form || !dom.modal) return;
    dom.form.reset();
    clearFormError();

    if (goal) {
        if (dom.modalTitle) dom.modalTitle.textContent = "Modifier l'objectif";
        if (dom.idInput) dom.idInput.value = goal.id;
        if (dom.titleInput) dom.titleInput.value = goal.title || '';
        renderCategorySelect(state.customCategories, state.goals, goal.category);
        if (dom.targetDateInput) dom.targetDateInput.value = goal.target_date || '';
        if (dom.progressInput) dom.progressInput.value = goal.progress ?? 0;
        if (dom.descInput) dom.descInput.value = goal.description || '';
        if (dom.tagsInput) dom.tagsInput.value = getGoalTags(goal).join(', ');
    } else {
        if (dom.modalTitle) dom.modalTitle.textContent = 'Nouvel objectif';
        if (dom.idInput) dom.idInput.value = '';
        renderCategorySelect(state.customCategories, state.goals);
        if (dom.progressInput) dom.progressInput.value = 0;
        if (dom.tagsInput) dom.tagsInput.value = '';
    }

    dom.modal.style.display = 'flex';
    dom.titleInput?.focus();
}

function closeModal() {
    clearFormError();
    if (dom.modal) dom.modal.style.display = 'none';
}

function setSubmittingState(submitting) {
    state.isSubmitting = submitting;
    if (dom.saveBtn) {
        dom.saveBtn.disabled = submitting;
    }
}

async function saveGoalWithFallback(id, payload) {
    const candidates = [payload];

    if (Array.isArray(payload.tags)) {
        candidates.push({
            ...payload,
            tags: payload.tags.join(', ')
        });
    }

    const optionalKeys = ['tags', 'progress', 'status', 'is_completed', 'target_date', 'description'];
    let current = { ...payload };
    for (const key of optionalKeys) {
        if (key in current) {
            const next = { ...current };
            delete next[key];
            candidates.push(next);
            current = next;
        }
    }

    let lastError = null;
    for (const candidate of candidates) {
        const query = id
            ? supabase
                .from('goals')
                .update(candidate)
                .eq('id', id)
                .eq('profile_id', state.profileId)
                .select('*')
                .maybeSingle()
            : supabase
                .from('goals')
                .insert([{ ...candidate, profile_id: state.profileId }])
                .select('*')
                .maybeSingle();

        const { data, error } = await query;
        if (!error) {
            return { error: null, savedGoal: data || null };
        }

        lastError = error;
        if (error.code !== 'PGRST204') {
            break;
        }
    }

    return { error: lastError, savedGoal: null };
}

async function handleFormSubmit(event) {
    event.preventDefault();
    if (state.isSubmitting) return;

    clearFormError();

    if (!state.profileId) {
        const localUser = getStoredProfile();
        if (!localUser?.id) return;
        state.profileId = localUser.id;
    }

    const id = dom.idInput ? dom.idInput.value.trim() : '';
    const title = dom.titleInput ? dom.titleInput.value.trim() : '';

    if (!title) {
        showFormError("Le titre de l'objectif est obligatoire.");
        dom.titleInput?.focus();
        return;
    }

    const tags = dom.tagsInput ? parseTagsValue(dom.tagsInput.value) : [];

    const payload = {
        title,
        category: dom.categorySelect && dom.categorySelect.value ? dom.categorySelect.value : 'École',
        target_date: dom.targetDateInput && dom.targetDateInput.value ? dom.targetDateInput.value : null,
        description: dom.descInput && dom.descInput.value.trim() ? dom.descInput.value.trim() : null,
        tags
    };

    if (!id) {
        payload.status = 'in_progress';
    }

    setSubmittingState(true);
    try {
        const { error, savedGoal } = await saveGoalWithFallback(id, payload);
        if (error) {
            console.error("Erreur lors de l'enregistrement de l'objectif :", error);
            showFormError(error.message || "Impossible d'enregistrer l'objectif.");
            return;
        }

        const targetId = savedGoal?.id || id || null;
        if (targetId) {
            state.selectedGoalId = targetId;
            setGoalLocalTags(targetId, tags);
        }

        const existingGoal = id ? state.goals.find(g => String(g.id) === String(id)) : null;
        const targetTabStatus = existingGoal && isGoalCompleted(existingGoal) ? 'completed' : 'in_progress';
        state.activeStatus = targetTabStatus;
        dom.statusTabs.forEach(tab => {
            const tabStatus = tab.dataset.status || tab.dataset.timeline;
            tab.classList.toggle('active', tabStatus === targetTabStatus);
        });

        closeModal();
        await loadGoals();
    } finally {
        setSubmittingState(false);
    }
}

// ============================================================================
// Gestion des clics et interactions dans la liste des objectifs et le panneau de détails
// ============================================================================

async function handleListClick(event) {
    const card = event.target.closest('.goal-summary-card, .goal-card');
    if (!card || !card.dataset.id) return;

    const id = card.dataset.id;
    const goal = state.goals.find(g => String(g.id) === String(id));
    if (!goal) return;

    if (event.target.closest('.edit-goal-btn')) {
        openModal(goal);
        return;
    }

    if (event.target.closest('.delete-goal-btn')) {
        await deleteGoalById(id);
        return;
    }

    if (String(state.selectedGoalId) !== String(id)) {
        state.addingStepForPhaseId = null;
        state.isAddingPhase = false;
        state.selectedGoalId = id;
        renderGoals();
    }
}

async function handlePhasesContainerClick(event) {
    const goal = state.goals.find(g => String(g.id) === String(state.selectedGoalId));
    if (!goal) return;

    if (event.target.closest('.cancel-inline-btn')) {
        state.addingStepForPhaseId = null;
        state.isAddingPhase = false;
        renderGoals();
        return;
    }

    if (event.target.closest('.add-phase-btn')) {
        state.addingStepForPhaseId = null;
        state.isAddingPhase = true;
        renderGoals();
        return;
    }

    const confirmPhaseBtn = event.target.closest('.confirm-add-phase-btn');
    if (confirmPhaseBtn) {
        const input = dom.phasesContainer?.querySelector('.inline-phase-input');
        await createPhaseForGoal(goal.id, input ? input.value : '');
        return;
    }

    const phaseCard = event.target.closest('.phase-card');
    if (!phaseCard || !phaseCard.dataset.phaseId) return;
    const phaseId = phaseCard.dataset.phaseId;

    if (event.target.closest('.edit-phase-btn')) {
        const phase = state.phases.find(p => String(p.id) === String(phaseId));
        const currentTitle = phase?.title || phase?.name || '';
        const nextTitle = window.prompt('Nouveau nom de la phase :', currentTitle);
        if (nextTitle) {
            await renamePhase(phaseId, nextTitle);
        }
        return;
    }

    if (event.target.closest('.delete-phase-btn')) {
        await deletePhase(phaseId);
        return;
    }

    if (event.target.closest('.add-step-btn')) {
        state.isAddingPhase = false;
        state.addingStepForPhaseId = phaseId;
        renderGoals();
        return;
    }

    if (event.target.closest('.confirm-add-step-btn')) {
        const input = phaseCard.querySelector('.inline-step-input');
        await createStepInPhase(phaseId, input ? input.value : '');
        return;
    }

    const stepRow = event.target.closest('.step-row');
    if (!stepRow || !stepRow.dataset.stepId) return;
    const stepId = stepRow.dataset.stepId;

    if (event.target.classList.contains('step-checkbox')) {
        await toggleStepCompletion(stepId, event.target.checked);
        return;
    }

    if (event.target.closest('.edit-step-btn')) {
        const step = state.steps.find(s => String(s.id) === String(stepId));
        const currentTitle = step?.title || step?.text || step?.name || '';
        const nextTitle = window.prompt("Nouveau titre de l'étape :", currentTitle);
        if (nextTitle) {
            await renameStep(stepId, nextTitle);
        }
        return;
    }

    if (event.target.closest('.delete-step-btn')) {
        await deleteStep(stepId);
    }
}

async function handlePhasesContainerKeydown(event) {
    const goal = state.goals.find(g => String(g.id) === String(state.selectedGoalId));
    if (!goal) return;

    if (event.target.classList.contains('inline-phase-input')) {
        if (event.key === 'Enter') {
            event.preventDefault();
            await createPhaseForGoal(goal.id, event.target.value);
        } else if (event.key === 'Escape') {
            state.isAddingPhase = false;
            renderGoals();
        }
        return;
    }

    if (event.target.classList.contains('inline-step-input')) {
        const phaseCard = event.target.closest('.phase-card');
        const phaseId = phaseCard?.dataset.phaseId;
        if (event.key === 'Enter' && phaseId) {
            event.preventDefault();
            await createStepInPhase(phaseId, event.target.value);
        } else if (event.key === 'Escape') {
            state.addingStepForPhaseId = null;
            renderGoals();
        }
    }
}

function bindEvents() {
    dom.statusTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            dom.statusTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.activeStatus = tab.dataset.status || tab.dataset.timeline || 'in_progress';
            state.addingStepForPhaseId = null;
            state.isAddingPhase = false;
            renderGoals();
        });
    });

    dom.categoryFilterBar?.addEventListener('click', event => {
        const chip = event.target.closest('.filter-chip');
        if (!chip) return;

        dom.categoryFilterBar.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.categoryFilter = chip.dataset.filter || 'all';
        renderGoals();
    });

    dom.toggleCompleteDetailBtn?.addEventListener('click', async () => {
        const goal = state.goals.find(g => String(g.id) === String(state.selectedGoalId));
        if (!goal) return;
        const nextCompleted = !isGoalCompleted(goal);
        await setGoalCompletionStatus(goal, nextCompleted);
    });

    dom.editDetailBtn?.addEventListener('click', () => {
        const goal = state.goals.find(g => String(g.id) === String(state.selectedGoalId));
        if (goal) openModal(goal);
    });

    dom.deleteDetailBtn?.addEventListener('click', async () => {
        if (state.selectedGoalId) {
            await deleteGoalById(state.selectedGoalId);
        }
    });

    dom.phasesContainer?.addEventListener('click', handlePhasesContainerClick);
    dom.phasesContainer?.addEventListener('keydown', handlePhasesContainerKeydown);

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
    await Promise.all([loadDeadlinesForGoals(), loadGoals()]);
}

init();