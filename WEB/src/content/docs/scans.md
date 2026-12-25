---
title: Security scans
short: Check your project's packages and code for known problems.
group: Safety
order: 8
more: docs/vulnscan-usage.md
---

## Start one

Ask for it:

```text
Check this project for known vulnerabilities.
```

Or open **Security → Scans** in the [dashboard](/docs/dashboard) and press **Start scan**.

## What is checked

- **JavaScript and TypeScript packages.** The versions in your lock file are compared with a public list of known vulnerabilities.
- **Code and settings.** Files are searched for patterns that often lead to trouble.

Python, Go, Rust and container packages are recognised but not checked yet. A clean result is not proof that a project is safe.

## Work through the results

Open **Security → Findings**. Each one says how serious it is, where it is and what fixes it. You can also hand it to the agent:

```text
Fix the critical findings, run the tests, and scan again.
```

Mark a finding as fixed when it is. A new scan updates what is already there instead of listing it twice.

## Repeat it

A **monitor** repeats a scan, for example every day, and can tell you only about what is new. Monitors run while CyxCode is open. For checks that must never be missed, run the scan in your build system.
