window.googleTranslateElementInit = function () {
    if (!window.google || !window.google.translate) return;
    new window.google.translate.TranslateElement({
        pageLanguage: 'fr',
        includedLanguages: 'fr,en',
        autoDisplay: false
    }, 'google_translate_element');
};

(function initCustomLangPopover() {
    const btn = document.getElementById('lang-picker-btn');
    const popover = document.getElementById('lang-popover');
    const currentLabel = document.getElementById('lang-current-label');
    const options = document.querySelectorAll('.lang-option');

    if (!btn || !popover || !currentLabel) return;

    function detectActiveLang() {
        const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
        if (match && match[1].includes('/en')) return 'en';
        return 'fr';
    }

    function updateLabels(lang) {
        if (lang === 'en') {
            currentLabel.textContent = 'English';
            options.forEach(opt => {
                opt.textContent = opt.dataset.lang === 'fr' ? 'French' : 'English';
                opt.classList.toggle('active', opt.dataset.lang === 'en');
            });
        } else {
            currentLabel.textContent = 'Anglais';
            options.forEach(opt => {
                opt.textContent = opt.dataset.lang === 'fr' ? 'Français' : 'Anglais';
                opt.classList.toggle('active', opt.dataset.lang === 'fr');
            });
        }
    }

    function applyGoogleLanguage(targetLang) {
        const select = document.querySelector('#google_translate_element select.goog-te-combo');
        if (select) {
            select.value = targetLang;
            select.dispatchEvent(new Event('change'));
        } else {
            const cookieVal = `/fr/${targetLang}`;
            document.cookie = `googtrans=${cookieVal}; path=/`;
            document.cookie = `googtrans=${cookieVal}; path=/; domain=${window.location.hostname}`;
            window.location.reload();
        }
        updateLabels(targetLang);
    }

    btn.addEventListener('click', event => {
        event.stopPropagation();
        const isOpen = popover.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', String(isOpen));
    });

    options.forEach(opt => {
        opt.addEventListener('click', () => {
            const lang = opt.dataset.lang;
            applyGoogleLanguage(lang);
            popover.classList.remove('is-open');
            btn.setAttribute('aria-expanded', 'false');
        });
    });

    document.addEventListener('click', event => {
        if (!popover.contains(event.target) && !btn.contains(event.target)) {
            popover.classList.remove('is-open');
            btn.setAttribute('aria-expanded', 'false');
        }
    });

    updateLabels(detectActiveLang());
})();