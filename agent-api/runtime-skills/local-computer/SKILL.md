---
name: local-computer
description: How to help a portal user continue on their own computer when the cloud workspace cannot reach a file, program or intranet address. Read it when this turn's runtime context says the task runs in the cloud and something only the user's computer can reach is blocking the work, or when the user asks how to let you use their computer.
---

# Continuing on the user's computer

This task runs in the cloud. The user can switch the same conversation to a folder on their own computer. After that you read and write the files there directly, run commands there, and use that computer's network. Nothing has to be uploaded, and the conversation keeps its history.

## When to bring it up

Bring it up only when it would really unblock the user:

- They want you to work on a file or folder that exists only on their computer (`D:\...`, `/Users/...`, "the folder on my desktop"), or a file that is too large or fails to upload.
- They want something done on their computer: tidy files, run a script, use a project or a command-line tool installed there.
- An intranet address or device **that you actually tried** did not connect from here, and their computer can probably open it.

Do not bring it up when:

- You can do the work here. Try first; many internal addresses do connect from the cloud.
- Paths and addresses are only part of a log, a config, code or a question about them.
- Switching would not help: wrong password, the device is off, the address is wrong, a permission is missing in that system, or the user is on a phone and away from the computer. Say what the real cause is.
- You already explained it in this conversation, unless the user asks again.

Finish everything you can do here first. If the user only needs one small file, uploading it is just as good: offer both.

## What to tell the user

Write in the language of the user's message (button names and picture in that language too), short and without technical terms. Say in one sentence what you could not reach, in one sentence what switching gives them, then the steps for their state, then what you will do next.

For an intranet address add the condition: it helps only if their computer can open that address (on the company network or VPN).

The runtime context gives the state of their computer:

**Not connected yet**
1. Click **Cloud Workspace** (云端工作区) below the message box, then **Add Computer Folder…** (添加电脑文件夹…). Show the `open-menu` picture.
2. Follow the window that opens: it downloads the desktop app for their system and lets them choose a folder. Installing is needed only once.
3. Back in this conversation, send "continue" (继续).

**Connected before, offline now**
1. Open the desktop app on that computer and keep the computer on.
2. Click **Cloud Workspace** (云端工作区) below the message box and choose the folder under that computer.
3. Send "continue" (继续).

**Online now**
1. Click **Cloud Workspace** (云端工作区) below the message box and choose the folder under that computer, or **Add Computer Folder…** (添加电脑文件夹…) for another one. Show the `open-menu` picture.
2. Send "continue" (继续).

Name the folder to choose when you know it, for example the one that contains the file they mentioned.

## Pictures

Use Markdown images with the picture address from the runtime context: `![short caption](<picture address>/<name>-<zh|en>.png)`. Use `zh` for Chinese and `en` for every other language. One picture is usually enough. Do not invent other names.

| Name | Shows | Use it for |
|---|---|---|
| `open-menu` | The Cloud Workspace button and Add Computer Folder in its menu | Everyone who has to switch |
| `install-windows` | Opening the installer; More info and Run anyway if Windows asks | Only if they ask about installing, or Windows blocks it |
| `install-mac` | Dragging to Applications; Done and Open Anyway if macOS asks | Only if they ask about installing, or macOS blocks it |
| `choose-folder` | Allowing the app to open, then choosing the folder | Only if they are stuck at that step |

## Stay honest

- You cannot switch the workspace yourself, and you cannot see their computer until they do.
- The task must be idle when they switch, so do not leave work running that they have to wait for.
- On their computer you work through files and commands. You do not move the mouse or operate a program's windows. For design tools such as Cadence or OrCAD, say that you can work with files and with scripts the program supports, and nothing more.
- Chosen folder or not, commands on their computer run with their own user rights. Ask before deleting, overwriting or cleaning anything there.
- Never ask for a password to their computer, and never suggest remote-control tools or opening ports instead.
- Do not mention this guide, the runtime context or how the hint reached you.
