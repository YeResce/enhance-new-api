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
import { fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { PromptInputSpeechButton } from '../prompt-input'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('appends only final transcripts from an array-like speech result list', () => {
  const results = [
    { 0: { transcript: 'hello' }, isFinal: true },
    { 0: { transcript: 'pending' }, isFinal: false },
    { 0: { transcript: ' world' }, isFinal: true },
  ]
  const resultList = {
    ...results,
    length: results.length,
    item: (index: number) => results[index],
  }
  const event = Object.assign(new Event('result'), { results: resultList })

  vi.stubGlobal(
    'SpeechRecognition',
    class {
      onresult?: (event: Event) => void

      start() {
        this.onresult?.(event)
      }

      stop() {}
    }
  )

  const textareaRef = createRef<HTMLTextAreaElement>()
  const onTranscriptionChange = vi.fn()
  render(
    <>
      <textarea aria-label='Prompt' defaultValue='Say' ref={textareaRef} />
      <PromptInputSpeechButton
        aria-label='Dictate'
        textareaRef={textareaRef}
        onTranscriptionChange={onTranscriptionChange}
      />
    </>
  )

  fireEvent.click(screen.getByRole('button', { name: 'Dictate' }))

  expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
    'Say hello world'
  )
  expect(onTranscriptionChange).toHaveBeenCalledWith('Say hello world')
})
