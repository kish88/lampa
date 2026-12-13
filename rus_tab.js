(() => {
    'use strict';

    const PLUGIN_NAME = 'rus_custom_tab';
    const MENU_TITLE = 'Русское';

    const now = new Date();
    const CURRENT_YEAR = now.getFullYear();
    const TODAY_STR = now.toISOString().split('T')[0];
    const EXCLUDE_TV_GENRES = '10763,10767,10764';

    // ID российских онлайн-кинотеатров (Networks) в базе TMDB:
    // 2493 — START, 2859 — PREMIER, 3923 — Иви, 3827 — КиноПоиск, 3871 — Wink, 4085 — KION
    const CATEGORIES = [
        {
            title: `Новинки ${CURRENT_YEAR} (фильмы)`,
            endpoint: 'discover/movie',
            query: `with_origin_country=RU&primary_release_year=${CURRENT_YEAR}&primary_release_date.lte=${TODAY_STR}&sort_by=popularity.desc`,
            params: {
                with_origin_country: 'RU',
                primary_release_year: CURRENT_YEAR,
                'primary_release_date.lte': TODAY_STR,
                sort_by: 'popularity.desc'
            }
        },
        {
            title: `Новинки ${CURRENT_YEAR} (сериалы)`,
            endpoint: 'discover/tv',
            query: `with_origin_country=RU&first_air_date_year=${CURRENT_YEAR}&first_air_date.lte=${TODAY_STR}&without_genres=${EXCLUDE_TV_GENRES}&sort_by=popularity.desc`,
            params: {
                with_origin_country: 'RU',
                first_air_date_year: CURRENT_YEAR,
                'first_air_date.lte': TODAY_STR,
                without_genres: EXCLUDE_TV_GENRES,
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Сериалы START',
            endpoint: 'discover/tv',
            query: 'with_networks=2493&sort_by=popularity.desc',
            params: {
                with_networks: '2493',
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Сериалы PREMIER',
            endpoint: 'discover/tv',
            query: 'with_networks=2859&sort_by=popularity.desc',
            params: {
                with_networks: '2859',
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Сериалы КиноПоиск',
            endpoint: 'discover/tv',
            query: 'with_networks=3827&sort_by=popularity.desc',
            params: {
                with_networks: '3827',
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Сериалы Иви',
            endpoint: 'discover/tv',
            query: 'with_networks=3923&sort_by=popularity.desc',
            params: {
                with_networks: '3923',
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Сериалы Wink и KION',
            endpoint: 'discover/tv',
            query: 'with_networks=3871|4085&sort_by=popularity.desc',
            params: {
                with_networks: '3871|4085',
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Топ фильмов по рейтингу',
            endpoint: 'discover/movie',
            query: 'with_origin_country=RU&vote_count.gte=20&sort_by=vote_average.desc',
            params: {
                with_origin_country: 'RU',
                'vote_count.gte': 20,
                sort_by: 'vote_average.desc'
            }
        },
        {
            title: 'Российские мультфильмы',
            endpoint: 'discover/movie',
            query: 'with_origin_country=RU&with_genres=16&sort_by=popularity.desc',
            params: {
                with_origin_country: 'RU',
                with_genres: '16',
                sort_by: 'popularity.desc'
            }
        }
    ];

    function RusContentComponent(object) {
        const network = new Lampa.Reguest();
        const scroll = new Lampa.Scroll({
            mask: true,
            over: true,
            step: 250
        });

        let items = [];
        const html = $('<div></div>');
        let active = 0;

        this.create = function () {
            this.activity.loader(true);
            const lang = Lampa.Storage.field('tmdb_lang') || 'ru';

            const requests = CATEGORIES.map((category) => new Promise((resolve) => {
                const apiUrl = Lampa.TMDB.api(
                    `${category.endpoint}?api_key=${Lampa.TMDB.key()}&language=${lang}&page=1&${category.query}`
                );

                network.silent(
                    apiUrl,
                    (res) => resolve({ category, results: res?.results || [] }),
                    () => resolve({ category, results: [] })
                );
            }));

            Promise.all(requests).then((responses) => {
                this.activity.loader(false);

                responses.forEach(({ category, results }) => {
                    if (results.length > 0) {
                        this.append({
                            title: category.title,
                            results,
                            url: category.endpoint,
                            params: category.params
                        });
                    }
                });

                if (items.length === 0) {
                    const empty = new Lampa.Empty();
                    html.append(empty.render());
                    this.start = empty.start;
                }

                this.activity.toggle();
            });

            return this.render();
        };

        this.append = function (element) {
            const item = new Lampa.InteractionLine(element, {
                url: element.url,
                card_events: {
                    onMenu: () => {},
                    onEnter: (card, data) => {
                        Lampa.Activity.push({
                            url: '',
                            component: 'full',
                            id: data.id,
                            method: element.url.includes('tv') ? 'tv' : 'movie',
                            card: data,
                            source: 'tmdb'
                        });
                    }
                }
            });

            item.create();
            item.onDown = () => this.down();
            item.onUp = () => this.up();
            item.onBack = () => this.back();

            item.onMore = () => {
                Lampa.Activity.push({
                    url: element.url,
                    title: element.title,
                    component: 'category_full',
                    page: 2,
                    genres: '',
                    source: 'tmdb',
                    params: element.params
                });
            };

            scroll.append(item.render());
            items.push(item);
        };

        this.down = function () {
            active = Math.min(active + 1, items.length - 1);
            if (items[active]) {
                items[active].toggle();
                scroll.update(items[active].render(), true);
            }
        };

        this.up = function () {
            active--;
            if (active < 0) {
                active = 0;
                Lampa.Controller.toggle('head');
            } else if (items[active]) {
                items[active].toggle();
                scroll.update(items[active].render(), true);
            }
        };

        this.back = function () {
            Lampa.Activity.backward();
        };

        this.start = function () {
            if (Lampa.Activity.active().activity !== this.activity) return;

            Lampa.Controller.add('content', {
                toggle: () => {
                    Lampa.Controller.collectionSet(scroll.render());
                    if (items.length > 0 && items[active]) {
                        items[active].toggle();
                        scroll.update(items[active].render(), true);
                    }
                },
                left: () => {
                    if (window.innerWidth > 585) {
                        Lampa.Controller.toggle('menu');
                    }
                },
                up: () => {
                    if (active === 0) {
                        Lampa.Controller.toggle('head');
                    } else {
                        this.up();
                    }
                },
                down: () => this.down(),
                back: () => this.back()
            });

            Lampa.Controller.toggle('content');
        };

        this.pause = () => {};
        this.stop = () => {};

        this.render = function () {
            return scroll.render();
        };

        this.destroy = function () {
            network.clear();
            scroll.destroy();
            items.forEach((item) => item.destroy());
            html.remove();
            items = [];
        };
    }

    function startPlugin() {
        if (window[PLUGIN_NAME]) return;
        window[PLUGIN_NAME] = true;

        Lampa.Component.add(PLUGIN_NAME, RusContentComponent);

        const menuItem = $(`
            <li class="menu__item selector">
                <div class="menu__ico">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
                        <line x1="8" y1="21" x2="16" y2="21"></line>
                        <line x1="12" y1="17" x2="12" y2="21"></line>
                    </svg>
                </div>
                <div class="menu__text">${MENU_TITLE}</div>
            </li>
        `);

        menuItem.on('hover:enter', () => {
            Lampa.Activity.push({
                url: '',
                title: MENU_TITLE,
                component: PLUGIN_NAME,
                page: 1
            });
        });

        $('.menu .menu__list').eq(0).append(menuItem);
    }

    if (window.appready) {
        startPlugin();
    } else {
        Lampa.Listener.follow('app', (e) => {
            if (e.type === 'ready') startPlugin();
        });
    }
})();
