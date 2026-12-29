// LimTools — shared behaviour
// Feature flags keep future premium UI off until the content + checkout are ready.
const LIMTOOLS_CONFIG = {
    features: {
        premium: false
    },
    pricingModel: 'one-time', // planned default: free tools stay free, premium games unlock once
    analytics: {
        // Optional anonymous endpoint you control. Leave empty for local-only counts.
        endpoint: ''
    }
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

    // ---------- Privacy-friendly engagement analytics ----------
    // No cookies, no personal data, no third-party scripts. Counts are kept
    // locally and can optionally be forwarded to an endpoint you control.
    const Analytics = (() => {
        const STORAGE_KEY = 'limtools:analytics:v1';
        const dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
        const endpoint = config.analytics && config.analytics.endpoint;
        const enabled = !dnt;

        const emptyState = () => ({ cardClicks: {}, sectionViews: {}, updatedAt: null });

        const load = () => {
            try {
                const raw = window.localStorage.getItem(STORAGE_KEY);
                if (!raw) return emptyState();
                const parsed = JSON.parse(raw);
                return {
                    cardClicks: parsed.cardClicks || {},
                    sectionViews: parsed.sectionViews || {},
                    updatedAt: parsed.updatedAt || null
                };
            } catch (error) {
                return emptyState();
            }
        };

        let state = load();

        const save = () => {
            state.updatedAt = new Date().toISOString();
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            } catch (error) {
                // Storage can be unavailable in private mode; tracking is best-effort.
            }
        };

        const forward = (eventName, payload) => {
            if (!endpoint || typeof window.fetch !== 'function') return;
            // Only send an anonymous event when an endpoint is explicitly configured.
            window.fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ event: eventName, ...payload }),
                keepalive: true
            }).catch(() => {});
        };

        const track = (eventName, payload) => {
            if (!enabled) return;
            window.dispatchEvent(new CustomEvent('limtools:engagement', { detail: { event: eventName, ...payload } }));
            forward(eventName, payload);
        };

        return {
            trackCardClick(tool, section) {
                if (!enabled) return;
                const key = `${section || 'unknown'}::${tool}`;
                state.cardClicks[key] = (state.cardClicks[key] || 0) + 1;
                save();
                track('card_click', { tool, section, count: state.cardClicks[key] });
            },
            trackSectionView(section) {
                if (!enabled) return;
                state.sectionViews[section] = (state.sectionViews[section] || 0) + 1;
                save();
                track('section_view', { section, count: state.sectionViews[section] });
            },
            getSummary() {
                return JSON.parse(JSON.stringify(state));
            },
            reset() {
                state = emptyState();
                try {
                    window.localStorage.removeItem(STORAGE_KEY);
                } catch (error) {
                    // ignore storage errors
                }
            },
            enabled
        };
    })();

    // Expose the aggregate counter for owner checks (e.g. in the console).
    window.LimToolsAnalytics = Analytics;

    // Card click tracking (delegated, no per-link overhead).
    document.addEventListener('click', (event) => {
        const card = event.target.closest('.tool-card[data-group]');
        if (!card) return;
        const tool = card.querySelector('.tool-name')?.textContent?.trim() || 'unknown';
        const section = card.closest('[data-section]')?.dataset.section || card.dataset.group;
        Analytics.trackCardClick(tool, section);
    });

    // Section engagement: a section counts as viewed after 2 seconds in view.
    if (Analytics.enabled && 'IntersectionObserver' in window) {
        const viewTimers = new Map();
        const seen = new Set();
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const section = entry.target.dataset.section;
                if (!section) return;
                if (entry.isIntersecting) {
                    if (seen.has(section)) return;
                    viewTimers.set(section, window.setTimeout(() => {
                        seen.add(section);
                        Analytics.trackSectionView(section);
                    }, 2000));
                } else {
                    const timer = viewTimers.get(section);
                    if (timer) {
                        window.clearTimeout(timer);
                        viewTimers.delete(section);
                    }
                }
            });
        }, { threshold: 0.35 });
        sections.forEach((section) => observer.observe(section));
    }

    // ---------- Search keyboard shortcut ----------
    const searchKbd = document.getElementById('search-kbd');
    const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
    if (searchKbd) {
        searchKbd.textContent = isMac ? '⌘K' : 'Ctrl K';
    }
    document.addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            if (searchInput) {
                searchInput.focus();
                searchInput.select();
            }
        }
    });

    // ---------- Featured carousel ----------
    // Rotates between a Work tool and a party game. Pauses on hover/focus and
    // stays static when the visitor prefers reduced motion.
    const featured = document.getElementById('featured');
    if (featured) {
        const slides = Array.from(featured.querySelectorAll('[data-featured-slide]'));
        const dots = Array.from(featured.querySelectorAll('[data-featured-dot]'));
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let current = 0;
        let timer = null;

        const showSlide = (index) => {
            current = (index + slides.length) % slides.length;
            slides.forEach((slide, i) => {
                slide.hidden = i !== current;
                // Re-trigger the entrance animation on the active slide.
                if (i === current) {
                    slide.style.animation = 'none';
                    void slide.offsetWidth;
                    slide.style.animation = '';
                }
            });
            dots.forEach((dot, i) => {
                dot.setAttribute('aria-selected', i === current ? 'true' : 'false');
            });
        };

        const stopRotation = () => {
            if (timer) {
                window.clearInterval(timer);
                timer = null;
            }
        };

        const startRotation = () => {
            if (reduceMotion || slides.length < 2 || timer) return;
            timer = window.setInterval(() => showSlide(current + 1), 7000);
        };

        dots.forEach((dot, i) => {
            dot.addEventListener('click', () => {
                showSlide(i);
                stopRotation();
                startRotation();
            });
        });

        featured.addEventListener('mouseenter', stopRotation);
        featured.addEventListener('mouseleave', startRotation);
        featured.addEventListener('focusin', stopRotation);
        featured.addEventListener('focusout', startRotation);
        featured.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowRight') {
                showSlide(current + 1);
                dots[current]?.focus();
            } else if (event.key === 'ArrowLeft') {
                showSlide(current - 1);
                dots[current]?.focus();
            }
        });
        startRotation();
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
