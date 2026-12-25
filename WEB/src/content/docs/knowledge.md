---
title: Notes and knowledge
short: Pages about your project that you and CyxCode both read.
group: Everyday use
order: 5
more: docs/WIKI.md
---

## What it is for

Some things do not belong in code: why a decision was made, how a release works, what a customer agreed to. Put them in a note. CyxCode finds the right one when a question touches it.

Ask for it in the chat:

```text
Write a project note about how refunds work, based on what we just found.
```

Notes are Markdown files in your project. You can read them, edit them and keep them in Git like any other file.

## Your existing docs count too

Markdown files already in your project are found as well. There is nothing to import. In the dashboard, press **Read files again** after a large change.

## Connect pages

Link one note to another by its name in double brackets:

```markdown
Refunds follow the [[payment-provider-rules]].
```

The page you link to then shows where it is mentioned.

## See how it fits together

The **Graph** in the [dashboard](/docs/dashboard) draws your notes, code files, memories and topics, and the links between them. Pick one to see its neighbours.

The graph keeps itself up to date: when a project opens, CyxCode reads the files that changed since last time. It reads JavaScript and TypeScript files, and from version 3.2.3 also C, C++ and Python. It leaves out what git ignores and what you marked as confidential.

CyxCode also uses the graph in a chat. When your message fits a file or a note, the AI is told where it is, so it has less to search. Memories marked `sensitive` or `never_send` stay in the graph on your computer and are not sent this way.

## From the terminal

```bash
cyxcode wiki query refund
cyxcode wiki create "Refund rules" --tags payments
cyxcode wiki rename refund-rules "How refunds work"
cyxcode wiki delete refund-rules
```
