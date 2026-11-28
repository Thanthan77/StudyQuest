import { supabase } from './supabaseClient.js';
export function getTodayDate() {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function isGoalReachedToday(completedTasks) {
    if(completedTasks>=2) {
        return true;
    }
    return false;
}

export function handleFreezes(currentStreak, freezesCount, totalFreezesUsed, freezeUsedNotification, goalReachedToday, lastStreakDate, today) {
    let updatedFreezesCount = freezesCount;
    let updatedTotalFreezesUsed = totalFreezesUsed || 0;
    let updatedNotification = freezeUsedNotification;
    let updatedLastStreakDate = lastStreakDate;

    // Si l'objectif du jour est atteint : on vérifie si le streak actuel donne droit à un gel (tous les 7 jours)
    if (goalReachedToday) {
        updatedLastStreakDate = today;
        
        // Gain d'un gel tous les 7 jours (ex: 7, 14, 21...)
        if (currentStreak > 0 && currentStreak % 7 === 0) {
            updatedFreezesCount += 1;
        }
    } 
    //  Si l'objectif n'est pas atteint et qu'il y a un trou (utilisation d'un gel)
    else if (updatedFreezesCount > 0) {
        updatedFreezesCount -= 1;
        updatedTotalFreezesUsed += 1;
        updatedNotification = true; // Active l'alerte pour la prochaine connexion
        
        // Avancement virtuel de la date pour couvrir la transition du gel
        const lastDateObj = new Date(updatedLastStreakDate + 'T00:00:00');
        lastDateObj.setDate(lastDateObj.getDate() + 1);
        updatedLastStreakDate = lastDateObj.toISOString().split('T')[0];
    } 
    // Pas d'objectif atteint et plus de gels disponibles
    else {
        updatedLastStreakDate = null;
    }

    return {
        freezesCount: updatedFreezesCount,
        totalFreezesUsed: updatedTotalFreezesUsed,
        freezeUsedNotification: updatedNotification,
        lastStreakDate: updatedLastStreakDate
    };
}

export async function checkAndResetRecurringTasks(userId) {
    const today = getTodayDate();

    try {
        // Récupérer toutes les tâches récurrentes de l'utilisateur qui sont complétées
        const { data: recurringTasks, error } = await supabase
            .from('tasks')
            .select('*')
            .eq('user_id', userId)
            .eq('task_type', 'recurring')
            .eq('status', 'completed');

        if (error) throw error;
        if (!recurringTasks || recurringTasks.length === 0) return;

        // Vérifier chaque tâche complétée
        for (const task of recurringTasks) {
            if (!task.completed_at) continue;

            const taskDate = new Date(task.completed_at);
            const year = taskDate.getFullYear();
            const month = String(taskDate.getMonth() + 1).padStart(2, '0');
            const day = String(taskDate.getDate()).padStart(2, '0');
            const completedDateOnly = `${year}-${month}-${day}`;

            // Si la tâche a été complétée un jour PRÉCÉDENT, on la remet en 'pending'
            if (completedDateOnly < today) {
                const { error: updateError } = await supabase
                    .from('tasks')
                    .update({
                        status: 'pending',
                        completed_at: null
                    })
                    .eq('id', task.id);

                if (updateError) {
                    console.error(`Erreur lors de la réinitialisation de la tâche récurrente ${task.id} :`, updateError.message);
                }
            }
        }
    } catch (err) {
        console.error("Erreur dans checkAndResetRecurringTasks :", err.message);
    }
}

export function formatRecurrenceBadge(task) {
    if (task.task_type !== 'recurring') return '';
    
    if (task.recurrence_type === 'daily') {
        return `<span class="task-date"><i class="fa-solid fa-rotate"></i> Quotidienne</span>`;
    } else if (task.recurrence_type === 'weekly' && Array.isArray(task.recurrence_days)) {
        const dayMap = ['D', 'L', 'M', 'M', 'J', 'V', 'S']; // 0 = Dimanche, 1 = Lundi...
        const daysStr = task.recurrence_days.map(d => dayMap[d]).join(', ');
        return `<span class="task-date"><i class="fa-solid fa-rotate"></i> Hebdo (${daysStr})</span>`;
    }
    return '';
}

export function getActiveUserId() {
    const stored = localStorage.getItem('studyquest_user');
    if (!stored) return null;
    try {
        return JSON.parse(stored).id || null;
    } catch {
        return null;
    }
}

// ============================================================================
// Utils pour la gestion des objectifs, phases et étapes
// ============================================================================

export const LOCAL_PHASES_STORAGE_KEY = 'studyquest_goal_phases_v1';
export const LOCAL_TAGS_STORAGE_KEY = 'studyquest_goal_tags_v1';

export function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHtml(text = '') {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Nettoie un éventuel préfixe redondant (ex. "Phase 1 - ") saisi par l'utilisateur
export function normalizePhaseTitle(rawTitle) {
    return String(rawTitle || '')
        .trim()
        .replace(/^phase\s*\d+\s*[-:—–.]?\s*/i, '')
        .trim();
}

export function loadLocalTagsMap() {
    try {
        const raw = localStorage.getItem(LOCAL_TAGS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function saveLocalTagsMap(tagsByGoalId) {
    try {
        localStorage.setItem(LOCAL_TAGS_STORAGE_KEY, JSON.stringify(tagsByGoalId || {}));
    } catch (err) {
        console.error('Sauvegarde locale des tags impossible :', err);
    }
}

export function getLocalPhasesBundle() {
    try {
        const raw = localStorage.getItem(LOCAL_PHASES_STORAGE_KEY);
        if (!raw) return { phases: [], steps: [] };
        const parsed = JSON.parse(raw);
        return {
            phases: Array.isArray(parsed?.phases) ? parsed.phases : [],
            steps: Array.isArray(parsed?.steps) ? parsed.steps : []
        };
    } catch {
        return { phases: [], steps: [] };
    }
}

export function saveLocalPhasesBundle(phases = [], steps = []) {
    try {
        localStorage.setItem(
            LOCAL_PHASES_STORAGE_KEY,
            JSON.stringify({ phases, steps })
        );
    } catch (err) {
        console.error('Sauvegarde locale des phases impossible :', err);
    }
}