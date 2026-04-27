# HIIT Music Timer

A browser-based HIIT workout timer with TTS exercise announcements, crossfading background music, and animated backgrounds. No installation required — runs entirely in your browser.

*日本語版は下にスクロール ↓ / Japanese version below ↓*

---

## Try it now

**https://pianotaiq.github.io/hiit-music-timer/**

Open in Chrome or Edge for full functionality.

---

## Quick start

1. Open the URL above in Chrome
2. Click **⚙** (bottom-right) to set up your exercises — the defaults are samples, replace them with your own workout
3. Click **+ Add Folder** to add a music folder from your device
4. Select a workout set from the dropdown
5. Press **START**

---

## Adding music

Click **+ Add Folder** to grant the browser read access to a folder on your device. All supported audio files in the folder (including subfolders) are added to the playlist.

> Chrome will ask: *"Allow this site to view and copy files?"*
> **Your files are never uploaded. "Copy" means reading into memory for playback only — nothing leaves your device.**

Chrome requires you to re-grant folder access each session. Your folder list and track selections are remembered between sessions.

---

## Audio formats

| Format | Notes |
|--------|-------|
| MP3 | ✅ |
| M4A / AAC | ✅ DRM-free only |
| WAV | ✅ |
| OGG | ✅ |
| FLAC | ✅ |
| M4P / DRM | ❌ Cannot be played |

> Apple Music downloads and DRM-protected iTunes purchases cannot be played.
> iTunes Store purchases from 2009 onward (iTunes Plus) are generally DRM-free.

---

## Browser support

| Browser | Support |
|---------|---------|
| **Chrome** | ✅ Full — recommended |
| **Edge** | ✅ Full (Chromium-based) |
| Firefox | ⚠️ Sample music only |
| Safari | ⚠️ Sample music only |

Local folder selection requires the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API), available only in Chromium-based browsers.

---

## Advanced / Reference

### Controls

| Action | Control |
|--------|---------|
| Start | START button |
| Pause / Resume | Pause button |
| Stop (return to start) | Stop button |
| Seek within phase | Click the progress bar |
| Add music folder | + Add Folder |
| Remove music folder | ✕ button on folder header |
| Toggle track on/off | Checkbox next to track name |
| Toggle all tracks in album | Checkbox in album header |
| Collapse / expand album | ▼ / ▶ button |
| Edit exercises | ⚙ button (bottom-right) |

### Editing exercises

Click **⚙** (bottom-right) to open the exercise editor. You can:

- Add and delete exercise sets
- Edit set name, exercise duration, and rest duration
- Add, delete, and reorder exercises within a set
- Load a custom `exercises.json` file — see [SPEC.md](SPEC.md) for the format

### Music modes

| Mode | Behavior |
|------|----------|
| `random` (default) | New random track at the start of each exercise, starting at a random position |
| `player` | All tracks in alphabetical order, from the beginning, played continuously |

Set via `music_mode` in `exercises.json`. See [SPEC.md](SPEC.md) for details.

---

## License

MIT License. See [LICENSE](LICENSE).

Sample music in `sample_music/` is copyright © the original composer. All rights reserved.

---
---

# HIIT Music Timer（日本語）

ブラウザで動く HIIT ワークアウトタイマー。TTS による種目アナウンス、BGM クロスフェード、アニメーション背景を備えています。インストール不要 — ブラウザだけで動きます。

---

## 今すぐ試す

**https://pianotaiq.github.io/hiit-music-timer/**

Chrome または Edge で開くとフル機能が使えます。

---

## クイックスタート

1. 上の URL を Chrome で開く
2. **⚙**（右下）をクリックして種目を設定 — デフォルトはサンプルです。自分のワークアウトに合わせて変更してください
3. **+ Add Folder** をクリックして音楽フォルダを追加
4. ドロップダウンからワークアウトセットを選ぶ
5. **START** を押す

---

## 音楽の追加

**+ Add Folder** をクリックしてデバイス上のフォルダへのアクセスを許可します。フォルダ内（サブフォルダ含む）の対応音楽ファイルがプレイリストに追加されます。

> Chrome が「このサイトにファイルの表示とコピーを許可しますか？」と尋ねます。
> **ファイルがアップロードされることはありません。「コピー」は再生のためにメモリに読み込むことを意味し、データはデバイス外に出ません。**

フォルダのアクセス権はセッションごとに再付与が必要です（Chrome のセキュリティ仕様）。フォルダ一覧と曲の有効/無効はセッションをまたいで保持されます。

---

## 対応音楽フォーマット

| フォーマット | 備考 |
|------------|------|
| MP3 | ✅ |
| M4A / AAC | ✅ DRM なしのみ |
| WAV | ✅ |
| OGG | ✅ |
| FLAC | ✅ |
| M4P / DRM | ❌ 再生不可 |

> Apple Music のダウンロード曲や DRM 付き iTunes 購入曲は再生できません。
> 2009年以降の iTunes Store 購入曲（iTunes Plus）は通常 DRM フリーです。

---

## 対応ブラウザ

| ブラウザ | サポート |
|---------|---------|
| **Chrome** | ✅ フル機能 — 推奨 |
| **Edge** | ✅ フル機能（Chromium ベース）|
| Firefox | ⚠️ サンプル曲のみ |
| Safari | ⚠️ サンプル曲のみ |

ローカルフォルダの選択には [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API) が必要なため、Chromium 系ブラウザのみフル機能で動作します。

---

## 発展的な使い方 / リファレンス

### 操作一覧

| 操作 | コントロール |
|------|------------|
| 開始 | START ボタン |
| 一時停止・再開 | Pause ボタン |
| 停止（最初に戻る） | Stop ボタン |
| フェーズ内シーク | プログレスバーをクリック |
| 音楽フォルダの追加 | + Add Folder |
| 音楽フォルダの削除 | フォルダヘッダーの ✕ ボタン |
| 曲のオン/オフ | 曲名横のチェックボックス |
| アルバム一括オン/オフ | アルバムヘッダーのチェックボックス |
| アルバムの折りたたみ・展開 | ▼ / ▶ ボタン |
| 種目の編集 | ⚙ ボタン（右下）|

### エクサイズの編集

**⚙**（右下）をクリックするとエクサイズエディタが開きます。

- エクサイズセットの追加・削除
- セット名・エクサイズ時間・レスト時間の編集
- 種目の追加・削除・並び替え
- カスタム `exercises.json` の読み込み — フォーマットは [SPEC.md](SPEC.md) 参照

### 再生モード

| モード | 動作 |
|--------|------|
| `random`（デフォルト）| 各エクサイズ開始時にランダムな曲へ切り替え。ランダムな位置から再生開始 |
| `player` | 全曲をアルファベット順に冒頭から連続再生 |

`exercises.json` の `music_mode` で設定。詳細は [SPEC.md](SPEC.md) を参照。

---

## ライセンス

MIT License. [LICENSE](LICENSE) 参照。

`sample_music/` に含まれるサンプル曲の著作権は作曲者に帰属します。All rights reserved.
