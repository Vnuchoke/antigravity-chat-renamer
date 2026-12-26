# Chat Renamer для Antigravity

**Язык:** [English](README.md) · **Русский**

Плагин для Google Antigravity, добавляющий аналог функции **Rename with AI** из OpenChamber — компактную кнопку в правой боковой панели (**Rename Chat**) и слэш-команду `/rename-ai`. **Отдельный API-ключ LLM не требуется.**

## Возможности

- **Боковая панель Rename Chat (`aux_pane`):**
  - Кнопка **Rename with AI** в 1 клик для текущего открытого чата
  - Необязательное поле подсказки / стиля (например, `на английском`, `упомяни Docker`)
  - **Ещё раз** (`↻`) — запрос заметно другого варианта формулировки
  - **Отменить** (`↩`) — возврат предыдущего названия
  - Встроенное ручное редактирование (**Править**, `✎`)
  - История недавних переименований
  - Поддержка светлой/тёмной темы Antigravity и автоопределение языка интерфейса (`ru` / `en`) по локали хоста
- **Слэш-команда `/rename-ai`:** работает в любом чате на **Windows (PowerShell)** и **macOS / Linux (`python3`)**
- **Без отдельного API-ключа:** использует активную модель текущего чата и локальный API `ConversationService`
- **Готов сразу после установки:** собранные бандлы `dist/` включены в репозиторий — достаточно клонировать или распаковать архив

## Установка

### Рекомендуемый способ: Antigravity CLI

Установка напрямую из GitHub одной командой (работает на macOS, Linux и Windows):

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Или внутри интерактивной сессии `agy`:

```text
/plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Управление плагином: `agy plugin list`, `agy plugin enable chat-renamer`, `agy plugin disable chat-renamer`, `agy plugin uninstall chat-renamer`.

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

Поскольку собранные файлы `dist/` уже лежат в репозитории, можно скачать архив (**Code → Download ZIP**) с GitHub и распаковать его в:

- **macOS / Linux:** `~/.gemini/config/plugins/chat-renamer`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\chat-renamer`

#### Локально для одного проекта (workspace-level)

Разместите папку плагина (или подключите как git submodule) по пути `.agents/plugins/chat-renamer/` в корне нужного репозитория — плагин будет активен только в этом проекте.

#### Произвольная папка через `plugins.json`

Склонируйте репозиторий в любую папку (например, `~/dev/antigravity-chat-renamer`) и подключите его в `~/.gemini/config/plugins.json` (глобально) или `.agents/plugins.json` (для проекта):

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

Antigravity автоматически обнаруживает глобальные плагины. Если пункт **Rename Chat** не появился в кэше интерфейса сразу, обновите окно или перезапустите Antigravity App.

## Использование

### Кнопка в боковой панели

1. Откройте любой чат в Antigravity App.
2. Нажмите **`+`** в правой боковой панели и выберите **Rename Chat**.
3. При желании укажите подсказку/стиль и нажмите **Rename with AI**.
4. Используйте **Ещё раз**, **Отменить** или **Править** прямо из карточки.

### Слэш-команда

Введите `/rename-ai` прямо в чате:

```text
/rename-ai
/rename-ai на английском
/rename-ai упомяни Docker и Postgres
```

## Как это работает

Antigravity намеренно изолирует процессы `stdio` MCP-серверов от переменных `ANTIGRAVITY_LS_ADDRESS` и `ANTIGRAVITY_CSRF_TOKEN`. Чтобы соблюсти эту модель безопасности без хаков, хуков и сайдкаров:

1. MCP App **Rename Chat** (`ui://chat-renamer/app.html`) отправляет команду `/rename-ai` в активный чат через `app.sendMessage()`.
2. Агент формулирует короткий заголовок из 3–6 слов по уже доступному контексту диалога и обновляет его через локальный `product.v1.ConversationService/UpdateConversation` (с корректной UTF-8 кодировкой).
3. Агент вызывает `record_rename_state` на `chat-renamer_renamer`, чтобы открытая панель сразу обновилась и включила кнопку **Отменить**.

## Разработка

```bash
npm ci
npm run typecheck
npm run build
```

`scripts/build.mjs` собирает:

- `src/server.ts` → `dist/server.mjs` (Node.js ESM MCP-сервер)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (один самодостаточный HTML-файл для CSP iframe MCP App)

## Лицензия

[MIT](LICENSE)
