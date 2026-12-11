# Lessn: a better WebUntis client for Android and Windows

Lessn is an unofficial Android and Windows app for WebUntis. It shows your timetable, homework, exams and absences in a cleaner interface with more options.

## Install the APK (easy way)

1. Copy `Lessn-5.5.1.apk` to your phone, or download it from GitHub on the phone.
2. Tap it and allow installs from this source. If Play Protect warns, tap **More details → Install anyway**.
3. If 1.0 is already installed, this installs over it and keeps your data.
4. Open **Lessn**. Search for your school on the first screen, then sign in on the second.

If the search can't find your school, tap **Enter the server manually** and type the server (e.g. `nessa.webuntis.com`, or paste the full URL) and the school login name (the `school=` value in that URL).

## iPhone and iPad

- **Easiest:** open your Lessn server's `/app` in Safari → Share → **Add to Home Screen**. Full screen, own icon, offline, always up to date.
- **As a real app (.ipa):** built on GitHub (Actions → "iPhone app"; until this branch is merged into main, push a commit with `[ios]` in its message). Install it with AltStore, SideStore or Sideloadly, and upload it on the server (admin panel → Updates) so others get it too.
- Build it yourself on a Mac: `npm run ios`, then open `ios/App/App.xcodeproj` in Xcode.

## What's new in 5.5.1

- Animations only play when you switch screens; refreshing, new data and opening the app no longer replay them.
- Crash fixes: Android no longer closes Lessn when the page runs out of memory (it reloads instead), background tasks, widgets and notification buttons can't take the app down, and a broken screen shows a "Back to Home" card instead of a blank app. If Lessn can't start, it repairs its saved data and tries again.
- Menu → Data & updates → Error log: copy it when reporting a problem.

## What's new in 5.5

- **Your account everywhere:** your avatar sits in the top right corner of every tab; tap it for your Lessn account. The menu starts with your account card.
- **Simpler menu:** your places as tiles, and all settings in five groups (Appearance, Notifications, Accounts & logins, Timetable, Data & updates). Rarely used options are under "More options".
- **Themes + mode:** pick a theme (Lessn, Mono, Sakura, Liquid Glass, Material, One UI, iOS, Windows 11, Catppuccin, Forest, …) and then Auto, Light, Dark or Midnight (true black for OLED screens).
- **Tablet layout:** hold a tablet sideways and Lessn switches to the big layout with a sidebar.
- **Past lessons turn gray**, and on the weekend Home and the timetable show next week's plan.
- **AI math:** formulas in AI answers are shown as real formulas (works offline).
- **AI does things for you:** "put in a math test on Friday" adds it right away, with an Undo button. Works for tests, homework, events, notes and flashcards. Can be turned off in the AI settings.
- **Live chats:** IServ messenger and Lessn chats update live; if the live connection drops they keep checking every few seconds.

## What's new in 5.4

- **New look:**
  - The "Lessn" design is now the default for everyone on "Auto": soft aurora background, Plus Jakarta Sans font, floating dock with a **+** for quick add, and a greeting card on Home.
  - New icon for "Lessn Chats".
- **Lessn Chats:**
  - The messenger has its **own icon** on the home screen, plus long-press shortcuts on the Lessn icon (Messages, Ask the AI, Timetable, Homework).
  - New **Chats / Calls / Contacts** tabs, with call history and call-back.
  - **Sent / delivered / read** ticks.
  - Messages written offline wait and are sent later.
  - Long-press a chat to pin, mute, archive or mark it read.
- **Calls:**
  - Calls reconnect by themselves after a network switch.
  - Earpiece / speaker button on Android.
  - The call notification opens straight to the ringing screen.
  - TURN support for strict networks (see the server README).
- **AI helper knows everything:**
  - It sees the timetable, homework, upcoming tests, tests that **already happened**, grades, absences, calendar, notes, study plans, lesson summaries, recent chats and IServ.
  - It can **do things**: add homework, tests, events and notes, make flashcards, send a message, open GeoGebra with a graph. You confirm each one with a tap.
- **Past tests and homework are gone** from every list and widget. The AI still knows them as past.
- **Apps:**
  - GeoGebra (graphs, geometry, 3D, CAS), a scientific calculator, a unit converter, the periodic table, formula sheets (maths, physics, chemistry) and flashcards with spaced repetition (AI-made, Quizlet/Anki import and export).
  - A whiteboard, Wikipedia, a dictionary, a translator, weather and PhET experiments.
  - Quick links to Photomath, DeepL, Duolingo, Anki, Quizlet, Khan Academy, Serlo, Teams, Classroom and more.
- **Widgets:** new widgets (next lessons, bell countdown, weather, grade trend, flashcards due, quote of the day, recent chats, apps, coming up) and a new **large** size.

## What's new in 5.3.1

- **Message notifications:**
  - **Android:** new messages and calls arrive as notifications, also with Lessn closed. There is one notification per chat with the sender and the last messages, plus **Reply** and **Mark as read** right in the notification. Muted chats stay quiet, and a notification goes away when you read the chat in the app or on the PC.
    - "Instant delivery" keeps a small connection to the Lessn server so messages come at once; Android shows a silent notice for it, which you can hide. Without it, Lessn checks every 15 minutes.
  - **PC:** Windows notifications while Lessn runs in the taskbar; a click opens the chat.
  - **Inside the app:** a banner slides in at the top with a soft sound when a message comes in another chat; tap to open, swipe up to dismiss.
  - **Settings:** Menu → Notifications → Messages (also in the chat design sheet).

## What's new in 5.3

- **Messenger:**
  - You can scroll all the way up; older messages load by themselves. Long chats now also show their newest messages; before, they could get stuck on the oldest ones.
  - Swipe a message to the right to reply, and hold it for reactions and the menu.
  - Hold the microphone to record a voice message: let go to send, slide left to cancel, slide up to keep recording hands-free.
  - New voice player with a waveform and 1×, 1.5× or 2× speed; the next voice message plays by itself.
  - Your messages appear instantly with a small clock until they are sent.
  - A button jumps back to the newest messages and shows how many new ones came in.
  - Tap a quoted message to jump to it.
  - Only changed messages are redrawn, so pictures and the scroll position stay put.
- **Calls look like a real phone call:**
  - A big picture of the person, their name, and "Calling…", "Ringing…" or the call timer.
  - A ringback tone while you call, and an incoming-call screen with a ringtone and Accept / Decline.
  - Round buttons with labels, and you can flip the camera.
  - Video calls are full screen, with your own picture small and draggable.
  - Minimize the call into a green bar and keep chatting.
  - The person who is talking gets a ring, and a short "Call ended" screen shows at the end.
- **Sharing tests with your class works:**
  - New **+** button on the Exams tab.
  - Classmates get the test within seconds, live, not after minutes or only after restarting the app.
  - Each of your tests shows "Shared with 10a" or a share button.
  - If a share fails (offline), Lessn tries again by itself.
- **Widgets:**
  - On Home: today at a glance, homework, next test, holidays, pack your bag, this week, messages, grade average, clock, quick note, ask the AI and focus timer. Pick, order and resize them under Home → Widgets → Edit.
  - On the **Android home screen**: "Today", "Next lesson" and "Homework & tests". Long-press your home screen → Widgets → Lessn.
- **Setup:**
  - Welcome → Lessn account (create it right there) → look → tabs → widgets → notifications.
  - Each step has a progress bar and an explanation, then you see tips at the end.
- **New look and icon:**
  - New icon: an L that ends in a check mark.
  - Floating tab bar, softer cards, and press feedback.
  - Greeting on Home ("Good morning, Lena").
  - The + button now sits at the bottom right on every screen.
  - Smoother scrolling on phones (fewer blur effects).

## What's new in 5.1

- **One fixed Lessn server** (https://debian.tailc38929.ts.net). No address input anywhere; it is built into every app.
- **Messenger looks like WhatsApp**: green chat bar, doodle wallpaper, bubbles with tails, ✓✓ in blue when read, green unread badges. New **Chat design** (palette button): 5 color themes (Classic green, App colors, Midnight, Ocean, Rose), 6 wallpapers, 3 bubble shapes, 3 text sizes, Enter-to-send. Plus: filters (All / Unread / Groups / Archived), archive chats, emoji picker, double-tap a message for ❤️, photos/files/pinned messages in the chat info.
- **Website**: much more information (features, messenger, customize, how it works, privacy, FAQ), download buttons that always work, a releases list, and **account creation and management** on `/account`.
- Admin panel: create accounts.

## What's new in 5.0

- **Lessn Server**: one server for everyone (see [`lessn-server/`](../lessn-server/README.md)). It stores each student's data in `data/<school number>/<class>/<student>/`, keeps the app builds in `builds/android` and `builds/windows`, hosts the website with downloads and the web app, and comes with a secure **admin panel**. Set its address once in **`lessn.config.json`** (build option) or in the app under **Menu → Settings → Server**. Features that need it are hidden without a server and greyed out while it is offline.
- **Lessn accounts**: sign up with your WebUntis class (confirmed by WebUntis, no password sent). Settings, homework, notes, AI chats, summaries and your designs sync; logins and AI keys are backed up encrypted with your password. **On a new phone or after a reinstall: "Have a Lessn account?" → sign in → everything is back and the setup is skipped.** Account settings: name, username, status, about me, profile color, devices (sign out others), password, delete account.
- **Lessn Messenger**: chats, groups and an automatic class group; photos, videos, files, voice messages, polls, replies, reactions, edit, delete for everyone, pin, forward, search, read receipts (✓✓), typing, online status, mute/pin chats, group admins, reporting, and **calls, video calls and group meetings** (mute, camera, screen sharing on PC, raise hand).
- **Customize** (Menu → Customize, can also be a tab): **Look** (themes, colors, fonts, background style, card style, title size, tab bar style and labels, dropdown style, animated icons…), **Layout** (turn every Home block on/off and change the order, Homework/Exams/Menu options, tabs up to 5), **Gallery** (download and publish themes, layouts and complete GUIs on the server), **Files** (save your whole design as **custom.gui**, open one from a friend).
- **App updates**: the app checks the server; a popup offers the update and **Update** installs it (Android: download + installer, Windows: download + setup). Required updates pause the online features until installed.
- **Redesign**: the greeting on the first screen now **writes itself** stroke by stroke; dropdowns are rebuilt with rows that slide in one after another and icons that each move in their own way.
- Class sharing now runs through your Lessn account (no separate server address).

## What's new in 4.2

- **Class sharing**: homework and tests that someone in your class adds show up for everyone in the class, with **who added them** ("by Lena"). Set the server address under **Menu → Settings → Class server** (or in **Menu → Class sharing**, where you can also change it later), then tap **Join my class**. WebUntis confirms that you're in the class (your password is never sent). Your own homework and tests can be shared automatically or one by one; only you can change or delete what you shared. The server keeps one database sorted by school → class (see [`lessn-server/`](../lessn-server/README.md); it needs to run somewhere online, e.g. Fly.io or a small VPS).
- **Messenger fixed**: the chat list uses the full width again (the new-chat button no longer squeezes it), and avatars show sensible letters ("10a En+Ru" → **ER**, "10a - Politische Bildung" → **PB** instead of "1E"/"1-").
- Homework is grouped by date in the right order, and tests from your calendar no longer say "From lesson summary".

## What's new in 4.1

- **Phone ↔ PC from anywhere**: the phone and the PC no longer need the same Wi-Fi. On the phone: *Menu → PC → Connect over the internet* and type the internet code shown on the PC (e.g. `K7QD-M2X-P9FA`). Sync, PC files, uploads, the PC's AI, texts and the phone's shared folder then work over mobile data or another Wi-Fi. On the same Wi-Fi Lessn still connects directly (faster, big files).
- **Fixed: the PC not connecting**: the installer and the PC's Phone page now repair the Windows Firewall (old "block" rules from a cancelled Windows question, and networks set to *Public*). If port 47900 is taken, the PC uses the next free one and phones find it by themselves. When the PC gets a new address, the phone finds it again.
- **Texts and links between phone and PC**: send a text or link from one device and it shows up on the other right away (on the PC as a Windows notification).
- **Focus timer**: Pomodoro blocks (25/5, 45/10, 50/10, 90/15) per subject, a notification when time is up (also with the screen off), daily goal, streak and a 7-day overview. It shows on Home while it runs and syncs to the PC.
- **Recording fixes (4.0.3)**: Yes on "Record this lesson?" no longer closes the app; recording starts and stops by itself.

## What's new in 4.0

- **Setup after login**: pick a look (themes with previews, accent color, font, text size), your tabs, and which notifications you want, then AI (one tap for free AI without a key), IServ and your PC.
- **Calendar** (new tab, also in Menu): month view with exams, homework, your own events, holidays and IServ dates. Add events, exams, tests, presentations, reminders, trips, birthdays and days off, with time, reminder, weekly/yearly repeat and notes. Exams and tests you add count everywhere (Exams, Home, AI, study plans).
- **The AI knows your schedule**: every chat gets today's and tomorrow's lessons, upcoming exams and tests, homework due and your calendar.
- **"Have you studied?"**: 7, 3 and 1 day before each exam (adjustable) Lessn asks, on Home and as a notification. *Not yet* opens help: study plan, explanations, quiz, flashcards as PDF, or study time in the calendar.
- **Record each lesson on request** (phone only): 10 minutes before each lesson Lessn asks *Record Maths?* on Home and as a notification, with **Yes** and **No** (change the time or subjects in Menu → Notifications). Tap **Yes** and it starts with the lesson and stops at the end, even with the phone locked. The summary then lists homework with due date, whether it is **graded** and how important it is, tests (one tap into the calendar), and AI suggestions (study plan, quiz, flashcards). Add homework one by one or all at once; save the summary as PDF.
- **AI chat**: answers with headings, tables, --- lines, task lists, quotes and code; titles written by the AI; copy, read aloud, share, save as PDF, try again, ask another AI. The AI can **create files** (PDF, Markdown, CSV, HTML, SVG…) that appear as attachments to open or save, and **run code**: Python (with numpy, pandas, matplotlib; plots and files appear in the chat, needs internet the first time) and JavaScript, with *Fix with AI* on errors.
- **More AIs**: Groq, xAI Grok, DeepSeek, Perplexity, Cohere, Cerebras, Together, Fireworks, GitHub Models, Hugging Face, NVIDIA, SambaNova, Moonshot Kimi, Alibaba Qwen and Z.ai GLM, besides Gemini, OpenAI, Claude, Mistral, OpenRouter, your PC and any OpenAI-compatible server. **Without API keys**: *Pollinations* works with no account; *Sign in with OpenRouter* gets a key by logging in (free models included).
- **Notifications that work**: lesson reminders on by default, the permission is asked once, a health check shows and fixes problems (notifications off, exact alarms, battery saver), a test button, and change alerts (cancelled lessons, substitutions, room changes) are checked every 30 minutes even when Lessn is closed. Tapping a notification opens the right screen.
- **Lesson popup actions**: add a test or event, remind me, record, ask AI, share, subject overview (exams, homework, summaries, average) and color.
- **AI holiday names**: cryptic WebUntis holiday names get proper names.
- **Multiple accounts**: Menu → tap your name → *Add another account* (siblings, second school). Each account keeps its own data.
- **Linked apps** (Menu): export exams, events and lessons to Google, Outlook or Apple Calendar (.ics), subscribe to calendars (school calendar, Google Calendar secret iCal link), OpenRouter sign-in, free AI, PC link.
- **Look and feel**: 13 new themes (Windows 11 light/dark, iOS light/dark, Nord, Dracula, Catppuccin Latte/Mocha, Rosé Pine, Solarized, Mint, Lavender, High contrast), 15 new fonts (incl. Segoe UI, Lexend, Atkinson Hyperlegible and OpenDyslexic for easier reading), animated switches and icons, smoother screen changes. On phones dropdowns open as full-screen pickers; on the PC they stay small popovers.

## Lessn in the browser

`lessn-web/Lessn-Web-5.5.1.zip` (or just `lessn-web/Lessn.html`) is the same app as one HTML file.
- **Double-click `Lessn.html`**: runs in any browser (AI, calendar, themes…). Browsers block the WebUntis/IServ login when the file is opened directly.
- **With the school login**: install [Node.js](https://nodejs.org), unzip, then start `start-windows.bat` (Windows) or `./start.sh` (Mac/Linux). Lessn opens at `http://localhost:8080`; phones in the same Wi-Fi can use the address shown in the window. The little server only passes requests on to your school (each browser gets its own login session) and stores nothing.
- Not in the browser: recording, notifications while the tab is closed, Do Not Disturb, attendance check, IServ files, PC link.
- Build it yourself: in `lessn-web/` run `npm install` and `npm run build`.

## Lessn for Windows

The installer is `lessn-desktop/Lessn-Setup-5.5.1.exe` (download it from GitHub on the PC).

1. Run it. Windows SmartScreen may warn because the installer is not signed: click **More info → Run anyway**.
2. Choose the folder and options: desktop shortcut, **Start with Windows (in the tray)** and **Allow phones in your network (firewall)** (asks for admin rights once; without it Windows asks the first time your phone connects — choose *Private networks*).
3. Lessn opens with the same features and themes as the phone, laid out for a big screen (sidebar, dialogs instead of bottom sheets).
4. **Already use Lessn on the phone?** The first screen on the PC shows a 6-digit code. On the phone open **Menu → PC → Search for my PC**, pick the PC and type the code. Your login, homework, notes, chats, AI keys and settings come over by themselves and the PC signs in.

5. **Different networks, or Wi-Fi blocks it?** Sign in to the same **Lessn account** on the phone and the PC (Menu → Lessn account). Then the phone shows the PC under **Menu → PC → PCs on your Lessn account**, and the PC shows the phone on its Phone page. They connect through the Lessn server on any network (files, sync, texts, the PC's AI). Lessn also switches to the server by itself when Wi-Fi and the direct internet link fail.
6. On the PC, the messenger shows the chat list and the open chat side by side (like WhatsApp Desktop), and the AI helper has a sidebar with all your chats.

**Closing the window keeps Lessn running** in the hidden icons of the taskbar (so your phone can reach the PC and reminders still pop up). Right-click the tray icon → **Quit Lessn** to close it completely. Uninstall it in Windows Settings → Apps.

### Phone ↔ PC (same Wi-Fi or over the internet)
- **Pair on the same Wi-Fi**: on the phone *Menu → PC → Search for my PC* (or type the address shown on the PC), then the 6-digit code from the PC's **Phone** page.
- **Pair from another network**: on the phone *Menu → PC → Connect over the internet*, then the longer internet code from the PC's **Phone** page (valid for 10 minutes).
- **Sync**: homework, notes, done-marks, AI chats, lesson summaries, study plans, grades and settings sync automatically (last change wins; layout settings stay per device). Logins and AI keys too, unless you turn that off.
- **PC files on the phone**: the PC shares the folder `Documents\Lessn` (change it on the PC's Phone page). On the phone you can browse it, open files in the viewer, upload photos, camera shots, files and scans, make folders, rename and delete. Also reachable from **Files → PC**.
- **Phone files on the PC**: on the phone choose *Share a folder with the PC* (e.g. Download or DCIM). The PC's Phone page then shows that folder: open files, send files to the phone, delete. This works while Lessn is open on the phone.
- **Local AI (free, private, no internet)**: install [Ollama](https://ollama.com/download/windows) on the PC, then on the PC's Phone page download a model (Gemma 3 4B, Qwen 3 8B, Llama 3.2 3B, Qwen 2.5 VL or any other) and tap **Use it as an AI helper**. On the phone tap **Use the PC's AI** on the PC page. It then appears as "Lessn PC (local AI)" in AI helpers and can be the default or a backup.
- On the same Wi-Fi the link is direct (port 47900, discovery on UDP 47901), protected by a pairing code and a private token per phone.
- Over the internet the messages go through a public relay ([ntfy.sh](https://ntfy.sh), or your own ntfy server: PC → Phone page → Relay server). Everything is end-to-end encrypted (AES-256-GCM) with a key only your PC and your phones know; the relay only sees random topic names and encrypted bytes. Files up to 14 MB work over the internet; use the same Wi-Fi for bigger ones. The phone answers the PC while Lessn is open. The internet link can be turned off on the PC.
- **PC not found?** Open the PC's Phone page: if Windows Firewall blocks Lessn, a *Fix it* button appears (asks for admin rights once). Or just use *Connect over the internet*.

### What is different on the PC
Lessons are recorded on the phone; the PC only shows their summaries (Summaries in the sidebar). Voice messages in the messenger work on the PC. Do Not Disturb and the "Are you at school?" location check are phone-only. IServ notifications and lesson reminders show as Windows notifications while Lessn runs in the tray.

### Build the Windows app yourself
In `lessn-desktop/`: `npm install`, then `npm start` to run it, or `npm run dist` to build the installer (needs `makensis` from NSIS; works on Windows, Linux or macOS, no Wine needed).

## First start

1. A **Hello** screen cycles through Hello / Hallo / Merhaba / Bonjour. Pick your language and tap the arrow.
2. **Find schools near me** uses your location once to list WebUntis schools in your town. You can also search by name.
3. Sign in with your WebUntis login.
4. Set up the **AI helper**: paste a free Gemini key, or skip.
5. Set up **IServ**: Lessn tries to find your school's IServ server automatically (via the school's website on OpenStreetMap). Enter your password, or skip.

## Features

- **Home is your day plan**: holiday banner, cancelled-lesson alert, Now/Next card, homework due today and tomorrow, today's study-plan tasks, new IServ notifications, announcements, all lessons of the day, and exams this week.
- **Tabs you choose**: Menu → Settings → Tabs. Pick up to 4 of Home, Week, Homework, Exams, IServ, AI, Grades, Attendance and Recorder, and change their order. Menu is always there and links to everything else.
- **Homework from everywhere**: WebUntis homework, **IServ tasks** ("Aufgaben") and your own homework (tap **+**). Every item has an **AI button** that opens a chat about that task. The chat already knows the task and what your last recorded lessons covered, and you can send photos.
- **AI providers**: Google Gemini, OpenAI (ChatGPT), Anthropic Claude, Mistral, OpenRouter (hundreds of models) or any OpenAI-compatible server (Groq, Ollama, LM Studio, DeepSeek…). **Link as many as you like** in Menu → Settings → AI helpers: pick a default, choose which AI does chats, study plans, files and lesson summaries, switch AI in every chat (the chip above the message bar), tap **Ask another AI** under an answer to compare answers, and turn on **Backup AI** so the next linked AI answers when one fails (limit reached, no credit). To add one, paste its key and save; the key is tested first. The **Model** dropdown lists every model your key can use (loaded automatically once a key is saved, or with the list button), each with its price per 1M tokens (input / output) or a **Free** / **Free tier** label, plus a rough cost per answer for the selected model. Long lists (OpenRouter) have a search box — type "free" to see only free models. Claude prices are Anthropic's list prices; OpenRouter prices come live from OpenRouter; Gemini, OpenAI and Mistral prices are built-in estimates (marked ≈, checked November 2026) — tap **Price list** for the provider's current prices. Lesson recordings need a provider that can handle audio (Gemini directly; OpenAI, Mistral and custom servers via speech-to-text). If your chat provider can't, Lessn uses another saved Gemini/OpenAI/Mistral key for the audio part.
- **AI helper**: a Gemini-style start screen with a greeting, suggestions for your homework, exams and last lesson, recent chats, and the message bar at the bottom. Free chats with photos, camera, documents (PDF pages and text files) and files straight from IServ, a tutor-style helper (hints first, full solutions if you ask) and quick-start questions.
- **Scan homework with AI**: in Homework → +, take a photo of the board, worksheet or planner and the AI fills in the homework (subject and due date) for you to confirm.
- **Exams**: tap an exam for **Study with AI** (explanations and quiz questions) and **Make a study plan**. The plan is built from your lesson summaries and spread over the days before the exam, with a checkbox for each task. Today's tasks show on Home.
- **Lesson recorder (beta)**: records a lesson and turns it into a summary that feeds the homework help and study plans. **Only record with your teacher's and class's permission (§201 StGB).**
- **IServ**, built into the app in your theme:
  - **Messenger**: chats with photos, files (tap to open them in the app), **voice messages**, invitations, edited messages and replies shown correctly, and new chats. Send photos, camera shots, any file, **Scan to PDF** (several pages from the camera), or a file from your IServ files. AI extras: **Summarize chat**, **AI reply** (suggests an answer; type a few words first to steer it) and **Translate** (long-press a message). Sign-in tries several ways (a saved session, IServ's messenger token, single sign-on with your IServ session, and a password login to the chat server). If none works, the screen shows what was tried and opens the IServ web messenger in the app instead. End-to-end encrypted chats can only be read on the IServ website.
  - **Files**: tap any file to **open it in the app**: photos, PDFs (page by page), text files, Word/PowerPoint/Excel/OpenDocument (as text), audio and video. Then **Open with…** another app, **Share**, **Save** to Downloads, or **Ask AI** (summary, simple explanation, quiz, flashcards, help with the tasks in it, or a chat about the file). Upload photos, camera shots, any files, **Scan to PDF** or a **text note**; new folder, rename and delete.
  - **Tasks**: current IServ tasks with description, attachments that open in the app, "Get help from AI", and hand-in through IServ.
  - **E-Mail extras**: attachments open in the app, plus **Summarize** (with tasks and deadlines) and **Draft a reply** with AI.
  - **E-Mail**, **Calendar**, **Notifications**, plus links to forums, video conferences, news, polls, plans, room booking, address book and your profile (these open in the in-app IServ browser).
  - **IServ notifications** for new messages and notifications, checked every 15 minutes.
- **Homework and tests in the timetable**: lessons show a badge when homework is due or a test is written in them (also as icons in the week grid and list). Tap a lesson to see the homework due, homework given in it, the test with "Study with AI", and add homework for that subject (due date defaults to the next lesson).
- **Week** as a list (default) or as a grid,, **Grades**, **Attendance** (with the optional "Are you at school?" location check), lesson reminders, Do Not Disturb during lessons, offline cache, and 9 languages (English, Deutsch, Türkçe, Français, Español, Polski, Українська, Русский, العربية, including right-to-left layout).

## Hidden customization

There's no visible menu for it. To open it, either **long-press the big title** on any screen, or go to **Menu** and **tap the version text at the bottom 7 times**.

Inside you can change:
- the **theme**, out of 14: Auto, Material Light/Dark, Liquid Glass Light/Dark, **One UI Light/Dark** (large collapsing titles, round cards, floating tab bar), Black, Sunset, Ocean, Forest, Paper, Neon and Pastel. Each theme has its own background, default font and animation style (slide, blur, bloom, wave, grow, page-flip, neon flicker, bounce).
- the **font**: theme default, System, Inter, Poppins, Nunito, Outfit, Space Grotesk, Lora or JetBrains Mono. All are bundled, so they work offline.
- the accent color, corner roundness, text size, font, density and lesson colors
- animations on or off
- each subject's color and name
- the timetable options
- the AI model
- a backup of your customization (copy and paste)

## Look and feel

All dropdowns, menus, pop-up dialogs and the date picker are drawn by the app in the current theme (no Android system dialogs). The app never vibrates: no haptic feedback, and its notifications are silent of vibration (sound only).

## Permissions (all optional, asked only when you turn a feature on)

- **Notifications**: lesson reminders and change alerts
- **Do Not Disturb access**: muting during lessons
- **Location, set to "Allow all the time"**: the "Are you at school?" check
- **Microphone**: the lesson recorder

## Build it yourself

You need Node 20+, JDK 21 and the Android SDK (platform 36). Android Studio installs the SDK for you.

```bash
cd lessn-app
npm install
npx cap sync android
cd android
./gradlew assembleRelease     # APK: android/app/build/outputs/apk/release/app-release.apk
```

To sign with your own key, create `android/keystore.properties` with this content:
```
storeFile=lessn-release.jks
storePassword=...
keyAlias=lessn
keyPassword=...
```
Without that file, the release build is signed with the debug key. That still installs fine.

The UI is plain HTML, CSS and JS in `www/js`: `api.js` (WebUntis), `iserv.js` (IServ), `ai.js` (Gemini), `data.js` (loading, caching, scheduling), `views.js` and `features.js` (screens), `login.js`, `i18n.js` (translations) and `app.js` (shell). Native Android code (alarms, Do Not Disturb, location check, recording service, IServ browser) is in `android/app/src/main/java/app/lessn/timetable/`. After you edit it, run `npx cap sync android` and build again. Icons are from Lucide (ISC); run `npm run icons` after adding names in `tools/build-icons.mjs`.

## Notes

- Your login is stored only in the app's private storage on your phone. It is sent only to your school's WebUntis server.
- Homework, exams and absences use the same endpoints as the WebUntis website. If your school turned a feature off, that tab stays empty.
- This app is not affiliated with Untis GmbH.
