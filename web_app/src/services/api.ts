import type { AiEngineStatus } from '../types/claim'

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api'

export async function checkAiEngineHealth(): Promise<AiEngineStatus> {
  const checkedAt = new Date().toISOString()
  try {
    const res = await fetch(`${API_BASE_URL}/health`, {
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) {
      return {
        operational: false,
        provider: 'unavailable',
        modelName: 'glm-ocr',
        message: `Backend API returned HTTP ${res.status}.`,
        checkedAt,
      }
    }
    const data = (await res.json()) as {
      operational: boolean
      provider: AiEngineStatus['provider']
      modelName: string
      message: string
    }
    return { ...data, checkedAt }
  } catch {
    return {
      operational: false,
      provider: 'unavailable',
      modelName: 'glm-ocr',
      message: 'Backend API offline. Start it with: uv run python -m axa_yadam.server',
      checkedAt,
    }
  }
}
