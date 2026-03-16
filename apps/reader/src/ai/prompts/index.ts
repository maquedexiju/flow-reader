import { systemPrompt } from './system'
import { summarizePrompt } from './summarize'
import { quotesPrompt } from './quotes'
import { readSectionPrompt } from './read-section'
import { analyzeSelectedPrompt } from './analyze-selected'

export const prompts = {
  system: systemPrompt,
  summarize: summarizePrompt,
  quotes: quotesPrompt,
  readSection: readSectionPrompt,
  analyzeSelected: analyzeSelectedPrompt,
}

export function fillPrompt(template: string, content: string): string {
  return template.replace(/\{\{content\}\}/g, content)
}
