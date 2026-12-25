---
title: The dashboard
short: See what the agent did, what it knows and what it cost.
group: Everyday use
order: 6
more: docs/USAGE.md
---

## Open it

Start CyxCode with a fixed port:

```bash
cyxcode web --port 4096
```

Then open `http://127.0.0.1:4096/dashboard/` in your browser. It runs on your computer and shows your data only to you.

![The Overview page of the dashboard, with recent activity, alerts and model use](/gallery/dashboard-home.png)

## The five areas

| Area | What you find there |
| --- | --- |
| Overview | What happened lately, and what needs your attention |
| Watch | Every file, command and web request, and the rules that limit them |
| Knowledge | Notes, memories and the graph that connects them |
| Security | Problems found by scans, and scans that repeat |
| Usage | Tokens and cost per model, and the errors CyxCode already knew |

The pages also fit on a phone.

## Look into something that happened

1. Open **Watch**. Flagged actions carry a coloured label.
2. Choose one to see what was asked at that moment, and why it was flagged.
3. To stop it next time, open **Rules** and add one.

## Use it from another computer

By default only your own computer can open the dashboard. Before you change that, set a password:

```bash
CYXCODE_SERVER_PASSWORD="choose-a-long-one" cyxcode serve --hostname 0.0.0.0 --port 4096
```

> Whoever can open this page can also use the agent. Never put it on the internet without a password and an encrypted connection.
