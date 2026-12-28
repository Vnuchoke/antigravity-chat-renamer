# Chat Renamer для Antigravity

**Язык:** [English](README.md) · **Русский**

Плагин для Google Antigravity, который добавляет ИИ-переименование, организацию
и наведение порядка в чатах — боковую панель **Rename Chat**, глобальный раздел
**Chat Hygiene**, автоматический хук `PreInvocation` и слэш-команды `/rename-ai`
и `/tidy-chats`. **Отдельный API-ключ LLM не требуется.**

## Требования

- **Node.js `>= 20.0.0`** в `PATH` (нужен для MCP-сервера, хука автопереименования
  и встроенного CLI `dist/conv-cli.mjs` — **`python3` больше не требуется**).

## Возможности

- **Боковая панель Rename Chat (`aux_pane`):**
  - Кнопка **Rename with AI** (`✨`) в 1 клик для текущего открытого чата
  - **3 варианта** (`🎯`) — генерирует 3–4 кликабельных чипа-кандидата для быстрого выбора
  - **Прикрепить к следующему запросу** (`📎`) через `app.updateModelContext()`, если хост поддерживает эту возможность
  - **Чипы пресетов стиля** (`Short`, `Conventional`, `Emoji`, `EN`, `RU`, `Ticket`) и поле подсказки с кнопкой очистки
  - **Ещё раз** (`↻`) — запрос заметно другого варианта формулировки
  - **Многошаговые Отмена / Повтор** (`↩` / `↪`, до 10 шагов на чат) с защитой `--expected-conv-id`
  - **Блокировка чата** (`🔒`) — защита выбранного вручную названия от автопереименования
  - Улучшенное встроенное редактирование (**Править**, `✎`) со счётчиком 120 символов и подтверждением сброса в автосводку
  - **Организовать** (`🏷️`) — переименование и простановка тегов за один шаг
  - Раскрываемая история переименований с поиском, восстановлением/удалением строк и очисткой
  - Сворачиваемая панель **Настройки** с сохранением в `config.json`
  - Горячие клавиши: `Ctrl/Cmd+Enter` (переименовать), `E` (править), `R` (обновить), `Esc` (отмена/закрыть)
  - Светлая и тёмная темы (контраст WCAG AA) и автовыбор языка интерфейса (`ru` / `en`)
- **Глобальный центр Chat Hygiene (`global` в боковом меню):**
  - Широкий дашборд, когда не открыт конкретный чат
  - Глобальные настройки и пресеты стиля по умолчанию
  - Общая история по всем чатам с поиском, фильтром по источнику, **экспортом в JSON** и **экспортом в CSV**
  - Карточки статистики инвентаризации (всего, без названия, с тегами, закреплённые, архивные), синхронизируемые через `/tidy-chats`
  - Кнопки копирования команд `/tidy-chats` и `/rename-ai` в 1 клик
- **Слэш-команды:**
  - `/rename-ai [подсказка]` — переименовать текущий чат
  - `/rename-ai --set-exact "<название>" [--undo] [--expected-conv-id <id>]` — точное ручное название, откат или сброс (`""`)
  - `/rename-ai --pick [подсказка]` — сгенерировать 3–4 варианта в панель выбора
  - `/rename-ai --organize [подсказка]` — переименовать и проставить теги (опционально `--pin`, `--star`, `--archive`, `--group`)
  - `/tidy-chats [--yes]` — аудит чатов, синхронизация инвентаризации, план и пакетное обновление
- **Хук автопереименования (`PreInvocation`):**
  - Режимы: `topic_pivot` (по умолчанию, проверка смены темы), `first_turn_only` и `periodic`
  - Учитывает блокировку ручных названий, фильтрует пустые/короткие реплики (с весом 3× для CJK) и читает локальный `.agents/chat-renamer.json`
- **Кроссплатформенный UTF-8 CLI (`dist/conv-cli.mjs`):** нулевые зависимости, Node 20+, передача через Base64 `--title-b64` / `--stdin`, поэтому кириллица, CJK, эмодзи, кавычки и апострофы не ломают шелл
- **Без отдельного API-ключа:** работает на активной модели текущего чата и локальном API `ConversationService`
- **Готов сразу после установки:** собранные бандлы `dist/` лежат в репозитории — достаточно клонировать или распаковать архив

## Установка

### Рекомендуемый способ: Antigravity CLI

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Или внутри интерактивной сессии `agy`:

```text
/plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Управление плагином: `agy plugin list`, `agy plugin enable chat-renamer`,
`agy plugin disable chat-renamer`, `agy plugin uninstall chat-renamer`.

### Альтернативные способы

#### Ручной `git clone`

```bash
# macOS / Linux
git clone https://github.com/Vnuchoke/antigravity-chat-renamer.git ~/.gemini/config/plugins/chat-renamer
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Vnuchoke/antigravity-chat-renamer.git "$env:USERPROFILE\.gemini\config\plugins\chat-renamer"
```

#### Скачать ZIP (без `git` и `npm`)

Скачайте архив (**Code → Download ZIP**) с GitHub и распакуйте его в:

- **macOS / Linux:** `~/.gemini/config/plugins/chat-renamer`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\chat-renamer`

#### Локально для одного проекта (workspace-level)

Разместите папку (или добавьте как git submodule) по пути `.agents/plugins/chat-renamer/`
в корне репозитория — плагин включится только в этом проекте.

#### Произвольная папка через `plugins.json`

Склонируйте репозиторий в любую папку и подключите его в `~/.gemini/config/plugins.json`
(глобально) или `.agents/plugins.json` (для проекта):

```json
{
  "entries": [
    {
      "path": "~/dev",
      "include_only": ["antigravity-chat-renamer"]
    }
  ]
}
```

Если **Rename Chat** или **Chat Hygiene** не появились сразу, перезагрузите или
перезапустите Antigravity App.

## Использование

### Боковая панель и глобальный центр

1. Откройте любой чат и нажмите **`+`** в правой боковой панели → **Rename Chat**.
2. Используйте **Rename with AI**, **3 варианта**, чипы стилей, **Ещё раз**, **Отменить/Повторить**, **Править**, **Блокировку** или **Организовать**.
3. Откройте **Chat Hygiene** в глобальном боковом меню, чтобы посмотреть статистику, найти/экспортировать историю по всем чатам и настроить пресеты по умолчанию.

### Слэш-команды

```text
/rename-ai
/rename-ai на английском
/rename-ai --pick кратко или с эмодзи
/rename-ai --organize упомяни Docker и Postgres
/rename-ai --set-exact "Фикс гонки обновления OAuth"
/tidy-chats
/tidy-chats --yes
```

## Хук автопереименования и настройка

Файл `hooks.json` регистрирует лёгкий хук `PreInvocation` (`node hooks/auto-rename.mjs`,
таймаут 5 с), который автоматически поддерживает актуальные названия чатов:

| Параметр | По умолчанию | Назначение |
| -------- | ------------ | ---------- |
| `autoRename.enabled` | `true` | Включить или отключить автопереименование |
| `autoRename.mode` | `"topic_pivot"` | `"topic_pivot"` (менять только при явной смене темы), `"first_turn_only"` (один раз в начале) или `"periodic"` (каждые `cadence` содержательных сообщений) |
| `autoRename.cadence` | `4` | Число содержательных сообщений между проверками в режимах `topic_pivot` / `periodic` (`1`–`50`) |
| `autoRename.minSubstantiveLen` | `25` | Минимальная длина запроса (CJK/кана/хангыль считаются с весом 3×) для срабатывания (`0`–`500`) |
| `autoRename.respectManualTitle` | `true` | Не трогать чаты с ручным переименованием или блокировкой (`🔒`) |
| `style.preset` | `"concise"` | `"concise"`, `"conventional"`, `"emoji"`, `"ticket"` или `"custom"` |
| `style.language` | `"auto"` | `"auto"`, `"en"`, `"ru"`, `"de"`, `"fr"`, `"es"`, `"zh"`, `"ja"` |
| `style.maxWords` | `6` | Ориентир по числу слов (`2`–`15`) |
| `autoTag.enabled` | `false` | Предлагать/ставить теги при автообновлении и организации |
| `autoTag.taxonomy` | `["bug","feature","refactor","docs","devops","research","testing"]` | Предпочтительный список тегов в нижнем регистре |
| `ui.locale` | `"auto"` | Переопределение языка панели (`"auto"`, `"en"`, `"ru"`) |

### Как быстро отключить автопереименование

- Выключите **Автопереименование** в разделе **Настройки**, **или**
- Задайте переменную окружения `CHAT_RENAMER_DISABLE_AUTO=1` (хук при этом
  продолжит обновлять `lastActiveConversationId`, чтобы панель знала активный чат).

### Настройки проекта (`.agents/chat-renamer.json`)

Положите необязательный файл `.agents/chat-renamer.json` в корень репозитория,
чтобы переопределить глобальные настройки для этого проекта (в панели появится бейдж):

```json
{
  "autoRename": {
    "mode": "first_turn_only",
    "respectManualTitle": true
  },
  "style": {
    "preset": "conventional",
    "language": "en",
    "maxWords": 5
  },
  "autoTag": {
    "enabled": true,
    "taxonomy": ["api", "ui", "infra", "docs"]
  }
}
```

## Архитектура

Antigravity намеренно изолирует процессы `stdio` MCP-серверов от
`ANTIGRAVITY_LS_ADDRESS` и `ANTIGRAVITY_CSRF_TOKEN`. Плагин соблюдает эту
границу с разделением файлов по одному писателю:

```mermaid
flowchart LR
  UI["MCP App UI (dist/app.html)"] <-->|"MCP App RPC"| MCP["MCP-сервер (dist/server.mjs)"]
  MCP <-->|"Чтение/запись state.json и config.json"| DATA["PLUGIN_DATA"]
  MCP -->|"Только чтение hook-state.json"| DATA
  HOOK["Хук PreInvocation (hooks/auto-rename.mjs)"] -->|"Только чтение config.json и state.json"| DATA
  HOOK -->|"Только запись hook-state.json"| DATA
  HOOK -.->|"Тихий запрос /rename-ai"| AGENT["Активный агент"]
  UI -.->|"sendMessage / updateModelContext"| AGENT
  AGENT -->|"node dist/conv-cli.mjs"| CLI["Conversation CLI (dist/conv-cli.mjs)"]
  CLI <-->|"Локальный HTTP+JSON + CSRF"| LS["product.v1.ConversationService"]
  AGENT -->|"record_rename_state / record_candidates / sync_inventory"| MCP
```

## Приватность и хранение данных

Все данные плагина хранятся локально в `${PLUGIN_DATA}` (при отсутствии
переменной — в `~/.gemini/antigravity/chat-renamer-data`):

- `config.json` — глобальные настройки пользователя (пишет `server.mjs`).
- `state.json` — история переименований, стеки отмены/повтора, блокировки, кандидаты и снимок инвентаризации (пишет `server.mjs`).
- `hook-state.json` — ID активного чата, счётчики сообщений и **только SHA-256 хеши запросов** (пишет `hooks/auto-rename.mjs`). **Открытый текст пользовательских запросов на диск не записывается.**

Все файлы записываются атомарно с правами `0o600` (чтение/запись только для
владельца) и никуда не отправляются. `dist/conv-cli.mjs` обращается только к
локальному адресу `ANTIGRAVITY_LS_ADDRESS`.

## Решение проблем

- **Блокировка порта в песочнице (код `2` / `SANDBOX_BLOCKED`):** в песочнице
  агента локальный HTTP-порт может вернуть `403` / `Port ... not allowed for HTTP`.
  Скиллы предписывают повторить вне песочницы только эту одну команду
  `conv-cli.mjs`. Коды `3` (`MISSING_ENV`) и `4` (`CONV_MISMATCH`) не эскалируются.
- **`node` не найден в `PATH` (mise / nvm / fnm):** Antigravity запускает
  MCP-серверы и хуки с системным `PATH`. Убедитесь, что Node.js `>= 20` доступен
  глобально (например, добавьте папку shims `mise` или bin по умолчанию `nvm` в `PATH`).
- **Панель не отображает последнее изменение:** нажмите **Обновить** (`R`),
  переключите фокус на панель или заново откройте **Rename Chat** после обновления плагина.
- **Повреждённый JSON-файл состояния:** битые `state.json` или `config.json`
  автоматически сохраняются как `*.corrupt.<timestamp>` и пересоздаются с чистой схемой.

## Разработка

```bash
npm ci
npm run typecheck
npm run check:scripts
npm run build
npm test
agy plugin validate .
```

`scripts/build.mjs` сверяет версии в `package.json` и `plugin.json` и собирает
3 отслеживаемых бандла в `dist/`:

- `dist/server.mjs` — Node.js ESM MCP-сервер (`src/server.ts`)
- `dist/conv-cli.mjs` — Node.js ESM CLI без зависимостей (`src/conv-cli.ts`)
- `dist/app.html` — самодостаточный HTML для MCP App (`src/ui/*`)

Для отладки UI без перезапуска хоста можно указать путь к альтернативному
`.html`-бандлу через переменную окружения `CHAT_RENAMER_APP_HTML`.

## Лицензия

[MIT](LICENSE)
