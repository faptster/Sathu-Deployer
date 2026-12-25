import { useState } from 'react'
import type { Prompt } from '../../../shared/api'

/** Shows a question from a session on top of its terminal. */
export function SessionPrompt({ prompt, onAnswer }: { prompt: Prompt; onAnswer(answers: string[] | null): void }) {
  const [values, setValues] = useState<string[]>(prompt.kind === 'input' ? prompt.fields.map(() => '') : [])
  const cancel = (): void => onAnswer(null)

  return (
    <div
      className="session-prompt"
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancel()
      }}
    >
      <form
        className="panel"
        role="dialog"
        aria-labelledby={`prompt-${prompt.id}`}
        onSubmit={(event) => {
          event.preventDefault()
          onAnswer(values)
        }}
      >
        {prompt.kind === 'host-key' ? (
          <>
            <h2 id={`prompt-${prompt.id}`}>ยืนยัน host key ของ {prompt.address}</h2>
            <p>แอปยังไม่เคยต่อ server นี้ เทียบ fingerprint กับของจริงก่อน ถ้าไม่ตรงอาจมีคนดักกลางทาง</p>
            <p className="fingerprint">
              {prompt.keyType}
              <br />
              {prompt.fingerprint}
            </p>
          </>
        ) : (
          <>
            <h2 id={`prompt-${prompt.id}`}>{prompt.title}</h2>
            {prompt.text && <p className="prompt-text">{prompt.text}</p>}
            {prompt.fields.map((field, index) => (
              <label key={index} className="field">
                {field.label}
                <input
                  type={field.secret ? 'password' : 'text'}
                  autoComplete="off"
                  autoFocus={index === 0}
                  value={values[index]}
                  onChange={(event) => setValues(values.with(index, event.target.value))}
                />
              </label>
            ))}
          </>
        )}
        <div className="actions">
          <button type="button" className="secondary" autoFocus={prompt.kind === 'host-key'} onClick={cancel}>
            ยกเลิก
          </button>
          <button type="submit" className="primary">
            {prompt.kind === 'host-key' ? 'ตรงกัน เชื่อมต่อ' : 'ส่ง'}
          </button>
        </div>
      </form>
    </div>
  )
}
