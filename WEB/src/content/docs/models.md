---
title: Models
short: Use an account you have, an API key, or a model on your own computer.
group: Basics
order: 3
more: README.md#providers-and-free-models
---

## Connect a provider

Type `/connect`, choose a provider and follow the steps. Then type `/models` to choose a model. Usage is billed by the provider, under the account you connected.

You can do the same outside the chat:

```bash
cyxcode providers login
cyxcode providers list
```

## New models appear by themselves

CyxCode reads the public list of models every hour. From version 3.2.1 it also asks a signed-in ChatGPT or Copilot account which models it may use, so you see what your plan really includes.

Is a new model missing? Refresh the list and start CyxCode again:

```bash
cyxcode models --refresh
```

Without internet, CyxCode uses the last list it saw. To stop it from fetching the list at all, set `CYXCODE_DISABLE_MODELS_FETCH=1`.

## A model on your computer

This costs nothing per message, and your code stays on your machine. Any server that speaks the OpenAI format works, such as [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai).

1. Start the server and load a model.
2. Add this to `opencode.json` in your project. Use the name that `ollama list` shows.

```json
{
  "$schema": "https://cyxcode.cyxwiz.ai/config.json",
  "provider": {
    "ollama": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Ollama",
      "options": { "baseURL": "http://127.0.0.1:11434/v1" },
      "models": {
        "qwen2.5-coder:7b": {
          "name": "Qwen 2.5 Coder 7B",
          "limit": { "context": 32768, "output": 4096 }
        }
      }
    }
  }
}
```

3. Start CyxCode again and pick the model with `/models`.

For LM Studio, use port `1234` instead of `11434`.

> Give the model room for at least 16,000 tokens. Small models can chat, but often fail at using tools. For real work, choose a larger one that supports tools.

## Free models

CyxCode has no free models of its own. A provider you connect may offer some, within its own limits. OpenCode Zen refuses CyxCode without your own Zen key, and its free models have not been tested here with one.

## Choose the model for a project

To always start with the same model, add it to `opencode.json`:

```json
{
  "model": "anthropic/claude-sonnet-5-6"
}
```
