/**
 * Base Skill - Common implementation for pattern-based skills
 */

import type { Pattern, PatternMatch, PatternSkill, SkillContext, SkillResult, Fix } from "./types"
import { Template } from "./template"

const tools: Record<string, RegExp | undefined> = {
  ansible: /\bansible/i,
  cicd: /\b(gh|glab|act|gitlab|github|jenkins|circleci|ci)\b/i,
  cloud: /\b(aws|sam|cdk|gcloud|gsutil|bq|az|azd)\b/i,
  kubernetes: /\b(kubectl|k9s|helm|minikube|kind|k3s|kustomize|oc|skaffold)\b/i,
  terraform: /\b(terraform|tofu|terragrunt|tf)\b/i,
  auth: /\b(curl|wget|https?|gh|git|npm|pnpm|yarn|bun|docker|aws|gcloud|az|oauth|jwt|login)\b/i,
  network: /\b(curl|wget|https?|ssh|ping|nc|nmap|dig|nslookup|iptables|ufw|firewall\S*|openvpn|wg|vpn)\b/i,
  scan: /\b(nmap|nikto|sqlmap|snyk|trivy|semgrep|gitleaks|trufflehog|bandit|zap|nuclei|audit|scan)\b/i,
  ssh: /\b(ssh\S*|scp|sftp|rsync|git)\b/i,
  ssl: /\b(openssl|curl|wget|https?|git|npm|pnpm|yarn|bun|pip3?|docker|certbot|ssl|tls)\b/i,
}

export abstract class BaseSkill implements PatternSkill {
  /** Built-in tool patterns apply only to commands that use the tool; learned ones match on their own. */
  protected contextual = true
  abstract name: string
  abstract description: string
  abstract version: string
  abstract triggers: string[]
  abstract patterns: Pattern[]

  /**
   * Match an error against all patterns in this skill
   */
  match(error: string, command?: string): PatternMatch | null {
    for (const pattern of this.patterns) {
      // "Pending" in a test report is not a Kubernetes problem: the command has to involve the tool.
      const tool = tools[pattern.category]
      if (this.contextual && command !== undefined && tool && !tool.test(command)) continue
      const regexMatch = pattern.regex.exec(error)
      if (regexMatch) {
        const captures = regexMatch.slice(1)
        const extracted: Record<string, string> = {}
        
        // Extract named captures if extractors defined
        if (pattern.extractors) {
          for (const [name, index] of Object.entries(pattern.extractors)) {
            if (captures[index]) {
              extracted[name] = captures[index]
            }
          }
        }
        
        return {
          pattern,
          captures,
          extracted,
        }
      }
    }
    return null
  }

  /**
   * Execute a fix for a matched pattern
   */
  async execute(ctx: SkillContext, match: PatternMatch): Promise<SkillResult> {
    const { pattern, captures } = match
    
    // Sort fixes by success rate (if known) then priority
    const sortedFixes = [...pattern.fixes].sort((a, b) => {
      // Prefer fixes with higher success rate
      const aRate = a.successRate ?? 0.5
      const bRate = b.successRate ?? 0.5
      if (aRate !== bRate) return bRate - aRate
      // Then by priority
      return a.priority - b.priority
    })

    for (const fix of sortedFixes) {
      // Substitute captures into command
      const command = this.substituteCaptures(fix.command, captures)
      
      if (!command) {
        // Manual fix - just show instructions
        return {
          handled: true,
          success: false,
          message: fix.instructions || fix.description,
          shouldRetry: false,
        }
      }

      // Ask for approval
      const resolved = { ...fix, command }
      const approved = await ctx.approve(resolved)
      if (!approved) {
        continue // Try next fix
      }

      // Execute the fix
      const result = await ctx.execute(command)
      
      if (result.success) {
        return {
          handled: true,
          success: true,
          fixApplied: resolved,
          message: `Fix applied: ${fix.description}`,
          shouldRetry: true,
          tokensSaved: this.estimateTokensSaved(ctx.errorOutput),
        }
      }
      
      // Fix failed, try next one
    }

    return {
      handled: true,
      success: false,
      message: "All fixes failed or were declined",
      shouldRetry: false,
    }
  }

  /**
   * Substitute regex captures into a command template
   * $1 -> first capture, $2 -> second, etc.
   */
  protected substituteCaptures(template: string | undefined, captures: string[]): string | undefined {
    if (!template) return undefined
    
    return Template.render(template, captures)
  }

  /**
   * Estimate tokens saved by using pattern match instead of LLM
   * Rough estimate: ~4 chars = 1 token, LLM would need error + context + response
   */
  protected estimateTokensSaved(errorOutput: string): number {
    const errorTokens = Math.ceil(errorOutput.length / 4)
    const contextTokens = 500 // Approximate system prompt / context
    const responseTokens = 200 // Approximate LLM response
    return errorTokens + contextTokens + responseTokens
  }

  /**
   * Get stats for this skill
   */
  stats(): { patterns: number; byCategory: Record<string, number> } {
    const byCategory: Record<string, number> = {}
    for (const pattern of this.patterns) {
      byCategory[pattern.category] = (byCategory[pattern.category] || 0) + 1
    }
    return {
      patterns: this.patterns.length,
      byCategory,
    }
  }
}
