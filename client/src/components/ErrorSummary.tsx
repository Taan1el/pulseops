import { useEffect, useRef, type MouseEvent } from 'react'
import { TriangleAlert } from 'lucide-react'

export interface FormProblem {
  /** The id of the field the problem belongs to. Leave it out for a problem with the whole form. */
  field?: string
  /** What went wrong and how to fix it. */
  message: string
}

/**
 * Lists what stopped a form from being submitted. It takes focus whenever a new list arrives, so a
 * keyboard or screen reader user lands on it, and each linked item moves focus to its field.
 */
export function ErrorSummary({ problems }: { problems: FormProblem[] }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (problems.length > 0) ref.current?.focus()
  }, [problems])

  if (problems.length === 0) return null

  const goToField = (field: string) => (event: MouseEvent) => {
    const target = document.getElementById(field)
    if (!target) return
    event.preventDefault()
    target.focus()
  }

  return (
    <div className="alert alert-error error-summary" ref={ref} role="alert" tabIndex={-1}>
      <TriangleAlert aria-hidden="true" size={16} strokeWidth={1.75} />
      <div className="error-summary-body">
        <h3 className="error-summary-title">There is a problem</h3>
        <ul>
          {problems.map((problem) => (
            <li key={`${problem.field ?? 'form'}:${problem.message}`}>
              {problem.field ? <a href={`#${problem.field}`} onClick={goToField(problem.field)}>{problem.message}</a> : problem.message}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
