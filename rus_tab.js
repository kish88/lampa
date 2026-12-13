(() => {
    'use strict';

    const PLUGIN_NAME = 'rus_custom_tab';
    const MENU_TITLE = 'Русское';
    const EXCLUDE_TV_GENRES = '10763,10767,10764';

    // ID российских онлайн-кинотеатров (Networks) в базе TMDB:
    // 2493 — START, 2859 — PREMIER, 3923 — Иви, 3827 — КиноПоиск, 3871 — Wink, 4085 — KION
    function getCategories() {
        // Дата берётся по часам устройства при каждом открытии вкладки
        const now = new Date();
        const year = now.getFullYear();
        const pad = (n) => String(n).padStart(2, '0');
        const today = `${year}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

        const movies = (title, query) => ({ title, method: 'movie', url: `discover/movie?${query}` });
        const series = (title, query) => ({ title, method: 'tv', url: `discover/tv?${query}` });

        return [
            movies(`Новинки ${year} (фильмы)`,
                `with_origin_country=RU&primary_release_year=${year}&primary_release_date.lte=${today}&sort_by=popularity.desc`),
            series(`Новинки ${year} (сериалы)`,
                `with_origin_country=RU&first_air_date_year=${year}&first_air_date.lte=${today}&without_genres=${EXCLUDE_TV_GENRES}&sort_by=popularity.desc`),
            series('Сериалы START', 'with_networks=2493&sort_by=popularity.desc'),
            series('Сериалы PREMIER', 'with_networks=2859&sort_by=popularity.desc'),
            series('Сериалы КиноПоиск', 'with_networks=3827&sort_by=popularity.desc'),
            series('Сериалы Иви', 'with_networks=3923&sort_by=popularity.desc'),
            series('Сериалы Wink и KION', 'with_networks=3871|4085&sort_by=popularity.desc'),
            movies('Топ фильмов по рейтингу', 'with_origin_country=RU&vote_count.gte=20&sort_by=vote_average.desc'),
            movies('Российские мультфильмы', 'with_origin_country=RU&with_genres=16&sort_by=popularity.desc')
        ];
    }

    function RusContentComponent() {
        const network = new Lampa.Reguest();
        const scroll = new Lampa.Scroll({
            mask: true,
            over: true,
            step: 250
        });

        let items = [];
        let active = 0;

        this.create = function () {
            this.activity.loader(true);
            const lang = Lampa.Storage.field('tmdb_lang') || 'ru';

            const requests = getCategories().map((category) => new Promise((resolve) => {
                const apiUrl = Lampa.TMDB.api(
                    `${category.url}&api_key=${Lampa.TMDB.key()}&language=${lang}&page=1`
                );

                network.silent(
                    apiUrl,
                    (res) => resolve({ category, results: (res && res.results) || [] }),
                    () => resolve({ category, results: [] })
                );
            }));

            scroll.minus();

            Promise.all(requests).then((responses) => {
                this.activity.loader(false);

                responses.forEach(({ category, results }) => {
                    if (results.length > 0) {
                        this.append(Object.assign({ results }, category));
                    }
                });

                if (items.length === 0) {
                    const empty = new Lampa.Empty();
                    scroll.append(empty.render());
                    this.start = empty.start.bind(empty);
                }

                this.activity.toggle();

                if (Lampa.Layer) {
                    Lampa.Layer.update(scroll.render());
                    Lampa.Layer.visible(scroll.render());
                }
            });

            return this.render();
        };

        this.append = function (element) {
            const item = new Lampa.InteractionLine(element, {
                url: element.url,
                card_events: {
                    onEnter: (card, data) => {
                        Lampa.Activity.push({
                            url: '',
                            component: 'full',
                            id: data.id,
                            method: element.method,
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
                    url: element.url, // фильтры должны быть прямо в url
                    title: element.title,
                    component: 'category_full',
                    page: 1,
                    source: 'tmdb'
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
                    if (items[active]) {
                        items[active].toggle();
                        scroll.update(items[active].render(), true);
                    }
                },
                left: () => {
                    if (window.innerWidth > 585) {
                        Lampa.Controller.toggle('menu');
                    }
                },
                up: () => this.up(),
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
