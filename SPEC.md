# HIIT Music Timer — Technical Specification (Web)

> Web version. Runs as a static site (GitHub Pages) in Chrome.
> No server, no installation. All processing is client-side.

---

## Local Development

```bash
git clone https://github.com/pianotaiq/hiit-music-timer.git
cd hiit-music-timer
python3 -m http.server 8765
# Open http://localhost:8765 in Chrome
```

No build step. Edit files and reload.

---

## State Machine

```
IDLE → ANNOUNCING → COUNTDOWN_EX → EXERCISE ──→ REST ──→ EXERCISE → ...
                                            └──────────────────────→ COMPLETE
                                                (REST is skipped after the final exercise)
```

| State | Description |
|-------|-------------|
| `IDLE` | Waiting for the user to press START. Set and music selection available. |
| `ANNOUNCING` | TTS announces "Number N. Exercise Name". Transitions to COUNTDOWN_EX when TTS finishes. |
| `COUNTDOWN_EX` | TTS counts "Three → Two → One" at 1-second intervals, then goes to EXERCISE. |
| `EXERCISE` | Timer counts down. Music mode controls track switching. Last `countdown_duration` s: yellow flash + TTS countdown. |
| `REST` | TTS: "Rest! Next, Number N. Name". Last `countdown_duration` s: yellow flash + TTS countdown. |
| `COMPLETE` | TTS: "Workout complete! Great job!" |
| `PAUSED` | Suspended mid-workout. AudioContext suspended; timer frozen. |

---

## exercises.json Format

```jsonc
{
  "settings": {
    "exercise_duration": 45,       // default exercise duration in seconds
    "rest_duration": 15,           // default rest duration in seconds
    "countdown_duration": 3,       // TTS countdown seconds at end of each phase
    "tts_voice": "Samantha",       // preferred Web Speech API voice name
    "tts_rate": 1.0,               // Web Speech API rate (1.0 = normal speed)
    "volume_exercise": 0.8,        // BGM volume during exercise
    "volume_rest": 0.9,            // BGM volume during rest (after TTS)
    "volume_countdown": 0.2,       // BGM volume during TTS / countdown
    "crossfade_duration": 5,       // crossfade length in seconds
    "music_mode": "random"         // "random" or "player" (see Music Modes)
  },

  // One or more exercise sets.
  // Selectable via dropdown on the IDLE screen.
  "exercise_sets": [
    {
      "name": "Hard (Short)",
      "exercise_duration": 20,     // overrides settings value for this set
      "rest_duration": 10,
      "exercises": [
        "Jumping Jacks",
        "Burpees"
        // ...
      ]
    }
  ]
}
```

Per-set `exercise_duration` / `rest_duration` override the global `settings` values.

Users can load their own `exercises.json` via the Settings modal (file drop).
User overrides are saved to `localStorage` and persist across sessions.

---

## Music System

### Supported Formats

Chrome natively plays **MP3, M4A/AAC, WAV, OGG, FLAC**.
No conversion or server-side processing required.
DRM-protected files (Apple Music downloads, old iTunes M4P) cannot be played.

### Music Sources

1. **Sample music** — bundled in `sample_music/`, listed in `sample_music/index.json`.
   Fetched with `cache: 'no-store'` to prevent browser disk caching.
   Blob URLs kept in memory for the session only.

2. **User folders** — selected via Chrome's File System Access API (`showDirectoryPicker`).
   Handles stored in IndexedDB; re-permission required each session (Chrome security policy).
   File contents read via `fileHandle.getFile()` → `URL.createObjectURL()` (disk-streamed, low memory).

Each source supports per-track enable/disable toggled in the IDLE music card.

### Music Modes (`music_mode`)

#### `"random"` (default)
- At the start of each **EXERCISE** phase, switches to a new randomly selected track.
- Track selection uses a shuffle queue (all enabled tracks played once before reshuffling).
- **Start position**: random between `5s` and `duration − (exercise_duration + rest_duration)`.
  Guarantees at least one full exercise+rest worth of audio remains from the start point.
  Falls back to `0` if the track is too short to satisfy the range.
- If a track ends mid-exercise, crossfade to the next track immediately.
- REST phase: current track continues.

#### `"player"`
- Plays all enabled tracks in alphabetical order, continuously.
- Each track plays from the beginning to end.
- Crossfade to next track when remaining ≤ `crossfade_duration + 0.5s`.
- Exercise/REST boundaries are ignored; music runs as continuous background.
- Loops back to the first track after the last.

### Crossfade

Uses Web Audio API with two `<audio>` elements (channel A and B) and a shared `masterGain`:

```
audioA → gainA ─┐
                 ├→ masterGain → AudioContext.destination
audioB → gainB ─┘
```

- `gainA` / `gainB`: blend between 0–1 for crossfade only.
- `masterGain`: overall volume (exercise / rest / countdown levels).
- Crossfade: `gainA` ramps 1→0, `gainB` ramps 0→1 over `crossfade_duration` seconds via `linearRampToValueAtTime`.
- After fade: channels swap roles (A becomes available for next crossfade).

### Volume Transitions

```
EXERCISE          → vol_exercise (0.8)
  last 3s         → vol_countdown (0.2)
REST (TTS)        → vol_countdown (0.2)
REST (after TTS)  → vol_rest (0.9)
  last 3s         → vol_countdown (0.2)
next EXERCISE     → vol_exercise (0.8)
```

---

## TTS

Uses the Web Speech API (`SpeechSynthesisUtterance`).
Voice selected by matching `tts_voice` name against available voices; falls back to any English local voice.
State transitions triggered by `utterance.onend` (ANNOUNCING → COUNTDOWN_EX).
TTS is cancelled on pause.

---

## Background Animations

### EXERCISE: Animated Gradient
CSS `linear-gradient` with `background-size: 400% 400%` and `@keyframes` animating `background-position` in a 4-point loop.
Warm palette ranging from dark brown to bright orange-yellow.

### REST: Floating Orbs
8 `<div>` elements with `border-radius: 50%` and CSS `filter: blur`.
Two independent `@keyframes` per orb (X and Y axes at different frequencies) approximate Lissajous-like paths.
Blue/cyan/lavender palette.

During the final `countdown_duration` seconds of any phase, a yellow `background` overrides the animation.

---

## UI

### Technology
Responsive HTML/CSS/JS. No frameworks. ES modules (`type="module"`).
Tested in Chrome (desktop). File System Access API requires Chrome desktop.

### IDLE Screen
- Workout set selector (dropdown)
- Music card:
  - Sample music + user folders
  - Per-track enable/disable checkboxes; album-level toggle (supports indeterminate state)
  - Collapse/expand per album (collapsed by default)
  - Scroll indicator (↓ more) when content overflows; scrolls within the card
  - `+ Add Folder` button (triggers `showDirectoryPicker`)
  - Folder `✕` remove button (with confirmation dialog)
- Disclaimer note (below card): explains Chrome's "view and copy" permission
- `START` button (always visible below the card)
- `⚙` button (bottom-right): opens Exercise Editor modal

### Workout Screen (ANNOUNCING / COUNTDOWN_EX / EXERCISE / REST)
```
  #3 / 10
  Exercise Name
  EXERCISE
       38
  [████████░░░░]
  [Pause]  [Stop]
```
Progress bar is clickable to seek within the current phase.

### Background Colors

| State | Color |
|-------|-------|
| IDLE / ANNOUNCING | Dark navy `#1a1a2e` |
| EXERCISE | Animated warm orange gradient |
| REST | Blue `#0d4a8a` with orb animation |
| COMPLETE | Green `#1a6b28` |
| PAUSED | Gray `#3a3a3a` |
| Countdown flash | Yellow `#c8a000` |

---

## Exercise Editor

Opened via `⚙` button. Replaces the need to edit `exercises.json` by hand.

- Add / delete exercise sets (minimum 1 required)
- Edit set name, `exercise_duration`, `rest_duration` inline
- Add / delete / reorder exercises within a set (▲/▼ buttons)
- Load external `exercises.json` file (overwrites current config)
- Changes saved to `localStorage` immediately

---

## Controls

Mouse-only. No keyboard shortcuts in initial release.

| Action | Control |
|--------|---------|
| Start workout | START button |
| Pause / Resume | Pause button (toggles) |
| Stop (return to IDLE) | Stop button |
| Seek within phase | Click progress bar |
| Select exercise set | Dropdown |
| Add music folder | + Add Folder |
| Remove music folder | ✕ button on folder header (with confirmation) |
| Toggle track on/off | Checkbox per track |
| Toggle album on/off | Checkbox in album header |
| Collapse/expand album | ▼/▶ button |
| Edit exercises / load exercises.json | ⚙ button (bottom-right) |

---

## State Persistence

| Data | Storage |
|------|---------|
| Selected exercise set index | `localStorage` |
| Sample track enabled state | `localStorage` |
| User folder handles | IndexedDB (`hiit-timer` DB, `folders` store) |
| User folder file enabled state | IndexedDB (within folder record) |
| User exercises.json overrides | `localStorage` |

FileSystemDirectoryHandle persists in IndexedDB but requires user re-permission each session.

---

# HIIT Music Timer — 技術仕様（Web 版）

> Web 版。GitHub Pages で静的サイトとして動作。Chrome 上で動きます。
> サーバー不要・インストール不要。すべての処理はクライアント側で実行されます。

---

## ローカル開発

```bash
git clone https://github.com/pianotaiq/hiit-music-timer.git
cd hiit-music-timer
python3 -m http.server 8765
# Chrome で http://localhost:8765 を開く
```

ビルド不要。ファイルを編集してリロードするだけです。

---

## 状態機械

```
IDLE → ANNOUNCING → COUNTDOWN_EX → EXERCISE ──→ REST ──→ EXERCISE → ...
                                            └──────────────────────→ COMPLETE
                                                （最後のエクサイズ後は REST をスキップ）
```

| 状態 | 説明 |
|------|------|
| `IDLE` | START 待機中。セットと音楽の選択が可能。 |
| `ANNOUNCING` | TTS が「Number N. 種目名」とアナウンス。完了後 COUNTDOWN_EX へ。 |
| `COUNTDOWN_EX` | TTS が「Three → Two → One」を1秒間隔で読み上げ、EXERCISE へ。 |
| `EXERCISE` | タイマーカウントダウン。音楽モードがトラック切り替えを制御。残り `countdown_duration` 秒：黄色フラッシュ＋TTS カウントダウン。 |
| `REST` | TTS：「Rest! Next, Number N. 種目名」。残り `countdown_duration` 秒：黄色フラッシュ＋TTS カウントダウン。 |
| `COMPLETE` | TTS：「Workout complete! Great job!」 |
| `PAUSED` | ワークアウト途中で一時停止。AudioContext を停止しタイマーを凍結。 |

---

## exercises.json フォーマット

```jsonc
{
  "settings": {
    "exercise_duration": 45,       // デフォルトのエクサイズ時間（秒）
    "rest_duration": 15,           // デフォルトのレスト時間（秒）
    "countdown_duration": 3,       // 各フェーズ終了前の TTS カウントダウン秒数
    "tts_voice": "Samantha",       // Web Speech API の音声名（優先）
    "tts_rate": 1.0,               // Web Speech API の速度（1.0 = 通常）
    "volume_exercise": 0.8,        // エクサイズ中の BGM 音量
    "volume_rest": 0.9,            // レスト中（TTS 後）の BGM 音量
    "volume_countdown": 0.2,       // TTS / カウントダウン中の BGM 音量
    "crossfade_duration": 5,       // クロスフェードの長さ（秒）
    "music_mode": "random"         // "random" または "player"（後述）
  },

  // 1つ以上のエクサイズセット。IDLE 画面のドロップダウンで選択。
  "exercise_sets": [
    {
      "name": "Hard (Short)",
      "exercise_duration": 20,     // このセットの設定値（settings を上書き）
      "rest_duration": 10,
      "exercises": [
        "Jumping Jacks",
        "Burpees"
        // ...
      ]
    }
  ]
}
```

セットごとの `exercise_duration` / `rest_duration` はグローバルの `settings` を上書きします。

独自の `exercises.json` は設定モーダル（ファイル読み込み）から反映できます。
ユーザー設定は `localStorage` に保存され、セッションをまたいで保持されます。

---

## 音楽システム

### 対応フォーマット

Chrome は **MP3 / M4A・AAC / WAV / OGG / FLAC** をネイティブ再生できます。
変換やサーバー処理は不要です。
DRM 保護ファイル（Apple Music ダウンロード曲、旧 iTunes M4P）は再生不可です。

### 音楽ソース

1. **サンプル曲** — `sample_music/` に同梱。`sample_music/index.json` でファイルを列挙。
   `cache: 'no-store'` でフェッチしてブラウザのディスクキャッシュを防止。
   Blob URL はセッション中のメモリにのみ保持されます。

2. **ユーザーフォルダ** — Chrome の File System Access API（`showDirectoryPicker`）で選択。
   ファイルハンドルは IndexedDB に保存。セッションごとに再許可が必要（Chrome のセキュリティ仕様）。
   ファイル内容は `fileHandle.getFile()` → `URL.createObjectURL()` で読み込み（ディスクストリーミング、低メモリ）。

各ソースは IDLE 画面の音楽カードで曲ごとにオン・オフを切り替えられます。

### 再生モード（`music_mode`）

#### `"random"`（デフォルト）
- **EXERCISE** フェーズの開始時に新しいランダムな曲へ切り替え。
- 曲の選択はシャッフルキュー（有効曲を全曲再生してから再シャッフル）。
- **開始位置**：`5秒` 〜 `duration − (exercise_duration + rest_duration)` の範囲でランダム。
  開始位置から少なくとも1セット分（エクサイズ＋レスト）の音楽が確保されます。
  短い曲でこの範囲が満たせない場合は `0`（冒頭）にフォールバック。
- エクサイズ中に曲が終わった場合は即座に次の曲へ。
- REST フェーズ：現在の曲を継続。

#### `"player"`
- 有効曲をアルファベット順に連続再生。
- 各曲は冒頭から終わりまで再生。
- 残り `crossfade_duration + 0.5秒` になったら次の曲へクロスフェード。
- エクサイズ・REST の境界は無視し、BGM として途切れなく流れます。
- 最後の曲が終わると最初に戻ってループ。

### クロスフェード

Web Audio API を使用。2つの `<audio>` 要素（チャンネル A・B）と共有 `masterGain` で構成：

```
audioA → gainA ─┐
                 ├→ masterGain → AudioContext.destination
audioB → gainB ─┘
```

- `gainA` / `gainB`：クロスフェード専用の 0〜1 ブレンド。
- `masterGain`：全体音量（エクサイズ・レスト・カウントダウン各レベル）。
- クロスフェード：`gainA` が 1→0、`gainB` が 0→1 へ `linearRampToValueAtTime` で `crossfade_duration` 秒かけてフェード。
- フェード完了後：チャンネルの役割を入れ替え（A が次のクロスフェードに使用可能に）。

### 音量遷移

```
EXERCISE          → vol_exercise (0.8)
  残り3秒         → vol_countdown (0.2)
REST（TTS 中）    → vol_countdown (0.2)
REST（TTS 後）    → vol_rest (0.9)
  残り3秒         → vol_countdown (0.2)
次の EXERCISE     → vol_exercise (0.8)
```

---

## TTS

Web Speech API（`SpeechSynthesisUtterance`）を使用。
`tts_voice` で指定した音声名を利用可能な音声と照合し、合致しない場合は英語のローカル音声にフォールバック。
状態遷移は `utterance.onend` で起動（ANNOUNCING → COUNTDOWN_EX）。
ポーズ時は TTS をキャンセル。

---

## バックグラウンドアニメーション

### EXERCISE：アニメーショングラジエント
CSS `linear-gradient` と `background-size: 400% 400%`、`@keyframes` による `background-position` の4点ループアニメーション。
ダークブラウンから鮮やかなオレンジ・イエローまでの温かみのあるパレット。

### REST：フローティングオーブ
`border-radius: 50%`・CSS `filter: blur` を適用した `<div>` を8個使用。
X 軸・Y 軸それぞれ異なる周期の `@keyframes` 2つで、リサージュ曲線に近い動きを近似。
青・シアン・ラベンダーのパレット。

各フェーズの残り `countdown_duration` 秒間は、黄色の背景がアニメーションを上書きします。

---

## UI

### 技術スタック
レスポンシブ HTML / CSS / JS。フレームワークなし。ES モジュール（`type="module"`）。
Chrome（デスクトップ）でテスト済み。File System Access API は Chrome デスクトップ必須。

### IDLE 画面
- ワークアウトセット選択（ドロップダウン）
- 音楽カード：
  - サンプル曲 ＋ ユーザーフォルダ
  - 各曲にオン/オフチェックボックス、アルバム単位の一括トグル（indeterminate 対応）
  - アルバムはデフォルトで折りたたみ、▼/▶ で展開
  - コンテンツが溢れる場合はカード内スクロール＋「↓ more」インジケータ
  - `+ Add Folder` ボタン（`showDirectoryPicker` を起動）
  - フォルダ `✕` 削除ボタン（確認ダイアログあり）
- 注釈テキスト（カード下）：Chrome の「表示とコピー」権限の説明
- `START` ボタン（常に表示）
- `⚙` ボタン（右下）：エクサイズエディタを開く

### ワークアウト画面（ANNOUNCING / COUNTDOWN_EX / EXERCISE / REST）
```
  #3 / 10
  Exercise Name
  EXERCISE
       38
  [████████░░░░]
  [Pause]  [Stop]
```
プログレスバーをクリックすると現在フェーズ内をシークできます。

### 背景色

| 状態 | 色 |
|------|----|
| IDLE / ANNOUNCING | ダークネイビー `#1a1a2e` |
| EXERCISE | アニメーション付きウォームオレンジグラジエント |
| REST | ブルー `#0d4a8a`（オーブアニメーション付き） |
| COMPLETE | グリーン `#1a6b28` |
| PAUSED | グレー `#3a3a3a` |
| カウントダウンフラッシュ | イエロー `#c8a000` |

---

## エクサイズエディタ

`⚙` ボタンで開くモーダル。`exercises.json` を手動編集せずにセット・種目を管理できます。

- エクサイズセットの追加 / 削除（最低1つ必須）
- セット名・`exercise_duration`・`rest_duration` のインライン編集
- 種目の追加 / 削除 / 並び替え（▲/▼ ボタン）
- 外部 `exercises.json` ファイルの読み込み（現在の設定を上書き）
- 変更は即座に `localStorage` に保存

---

## 操作

マウスのみ。初期リリースではキーボードショートカットなし。

| 操作 | コントロール |
|------|------------|
| ワークアウト開始 | START ボタン |
| 一時停止 / 再開 | Pause ボタン（トグル） |
| 停止（IDLE に戻る） | Stop ボタン |
| フェーズ内シーク | プログレスバーをクリック |
| エクサイズセット選択 | ドロップダウン |
| 音楽フォルダを追加 | + Add Folder |
| 音楽フォルダを削除 | フォルダヘッダーの ✕ ボタン（確認あり） |
| 曲のオン/オフ | 曲名横のチェックボックス |
| アルバム一括オン/オフ | アルバムヘッダーのチェックボックス |
| 折りたたみ / 展開 | ▼/▶ ボタン |
| 種目の編集 / exercises.json 読み込み | ⚙ ボタン（右下） |

---

## 状態の永続化

| データ | ストレージ |
|--------|----------|
| 選択中のエクサイズセット番号 | `localStorage` |
| サンプル曲の有効/無効状態 | `localStorage` |
| ユーザーフォルダのハンドル | IndexedDB（`hiit-timer` DB、`folders` ストア） |
| ユーザーフォルダ内ファイルの有効/無効状態 | IndexedDB（フォルダレコード内） |
| ユーザー定義の exercises.json | `localStorage` |

FileSystemDirectoryHandle は IndexedDB に保存されますが、セッションごとに再許可が必要です。

