/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
// This digest is a best-effort risk signal. No raw canvas image, GPU attributes,
// stable random identifier, or cross-site identifier is transmitted or persisted.
export async function collectRegistrationFingerprint(): Promise<string> {
  try {
    if (!globalThis.crypto?.subtle || typeof document === 'undefined') return ''
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 60
    let canvasSample = ''
    let gpuSample = ''
    try {
      const context = canvas.getContext('2d')
      if (context) {
        context.font = '16px sans-serif'
        context.fillStyle = '#369'
        context.fillText('new-api registration Ω', 3, 24)
        context.fillStyle = 'rgba(180, 40, 90, 0.5)'
        context.fillRect(20, 30, 110, 15)
        canvasSample = canvas.toDataURL()
      }
    } catch {
      /* Browsers may block canvas reads. */
    }
    try {
      const gpuCanvas = document.createElement('canvas')
      const gl = gpuCanvas.getContext('webgl')
      if (gl) {
        gpuSample = [
          gl.getParameter(gl.VENDOR),
          gl.getParameter(gl.RENDERER),
          gl.getParameter(gl.VERSION),
        ].join('|')
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      }
    } catch {
      /* GPU access is optional. */
    }
    const components = [
      'registration-v1',
      navigator.userAgent,
      navigator.languages.join(','),
      [
        screen.width,
        screen.height,
        screen.colorDepth,
        window.devicePixelRatio,
      ].join(','),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      navigator.hardwareConcurrency || 0,
      canvasSample,
      gpuSample,
    ]
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(components))
    )
    return Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, '0')
    ).join('')
  } catch {
    return ''
  }
}

export interface RegistrationContext {
  device_fingerprint?: string
  contact_note?: string
}
