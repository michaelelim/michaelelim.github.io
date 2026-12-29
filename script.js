// LimTools — shared behaviour
// Feature flags keep future premium UI off until the content + checkout are ready.
const LIMTOOLS_CONFIG = {
    features: {
        premium: false
    },
    pricingModel: 'one-time' // planned default: free tools stay free, premium games unlock once
};

document.addEventListener('DOMContentLoaded', () => {
    const config = LIMTOOLS_CONFIG;

    // ---------- Premium UI flag ----------
    const premiumFlag = Boolean(config.features && config.features.premium);
    const premiumNodes = document.querySelectorAll('[data-feature="premium"]');
    if (!premiumFlag) {
        premiumNodes.forEach((el) => el.setAttribute('hidden', ''));
    } else {
        premiumNodes.forEach((el) => el.removeAttribute('hidden'));
    }

    // Build premium section cards from preferences if a future config supplies them
    if (config.pricingModel === 'one-time') {
        document.documentElement.dataset.pricing = 'one-time';
    }

    // ---------- Scrollspy for sticky nav ----------
    const navLinks = Array.from(document.querySelectorAll('.site-nav__link[data-nav]'));
    const sections = Array.from(document.querySelectorAll('.tools-section[data-section]'));

    const setActiveNav = (id) => {
        navLinks.forEach((link) => {
            if (link.dataset.nav === id) {
                link.setAttribute('aria-current', 'true');
            } else {
                link.removeAttribute('aria-current');
            }
        });
    };

    if (sections.length && navLinks.length) {
        let ticking = false;
        const updateActive = () => {
            const offset = (document.querySelector('.site-nav')?.offsetHeight || 64) + 48;
            let active = sections[0].dataset.section;
            for (const section of sections) {
                if (section.getBoundingClientRect().top <= offset) {
                    active = section.dataset.section;
                }
            }
            setActiveNav(active);
            ticking = false;
        };

        const onScroll = () => {
            if (!ticking) {
                ticking = true;
                window.requestAnimationFrame(updateActive);
            }
        };

        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        updateActive();
    }

    // ---------- Lightweight search ----------
    const searchInput = document.getElementById('tool-search');
    const emptyState = document.getElementById('empty-state');
    const cards = Array.from(document.querySelectorAll('.tool-card[data-group]'));

    const applySearch = () => {
        const query = (searchInput?.value || '').trim().toLowerCase();
        let visibleTotal = 0;

        sections.forEach((section) => {
            const sectionCards = Array.from(section.querySelectorAll('.tool-card[data-group]'));
            let visibleInSection = 0;

            sectionCards.forEach((card) => {
                const haystack = [
                    card.querySelector('.tool-name')?.textContent || '',
                    card.querySelector('.tool-desc')?.textContent || '',
                    card.querySelector('.tool-category')?.textContent || '',
                    card.querySelector('.tool-meta')?.textContent || '',
                    card.dataset.group || ''
                ].join(' ').toLowerCase();

                const matches = !query || haystack.includes(query);
                card.classList.toggle('is-hidden', !matches);
                if (matches) {
                    visibleInSection += 1;
                    visibleTotal += 1;
                }
            });

            section.hidden = visibleInSection === 0;
            const count = section.querySelector('[data-count]');
            if (count) {
                count.textContent = `${visibleInSection} ${visibleInSection === 1 ? 'tool' : 'tools'}`;
            }
        });

        if (emptyState) {
            emptyState.hidden = visibleTotal !== 0;
        }
    };

    if (searchInput) {
        searchInput.addEventListener('input', applySearch);
        // Pressing Escape clears the filter.
        searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && searchInput.value) {
                searchInput.value = '';
                applySearch();
            }
        });
    }

    // ---------- Pricing modal skeleton ----------
    const pricingDialog = document.getElementById('pricing-dialog');
    document.querySelectorAll('[data-open-pricing]').forEach((button) => {
        button.addEventListener('click', () => {
            if (typeof pricingDialog?.showModal === 'function') {
                pricingDialog.showModal();
            }
        });
    });
    document.querySelectorAll('[data-close-pricing]').forEach((button) => {
        button.addEventListener('click', () => pricingDialog?.close());
    });
    pricingDialog?.addEventListener('click', (event) => {
        if (event.target === pricingDialog) pricingDialog.close();
    });
});
