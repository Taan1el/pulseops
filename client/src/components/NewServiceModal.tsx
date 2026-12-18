import { useState } from 'react'
import { X } from 'lucide-react'
import type { CreateServiceDto, ServiceTier } from '../../../shared/types'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { useReturnFocus } from '../hooks/useReturnFocus'
import { ErrorSummary, type FormProblem } from './ErrorSummary'

interface NewServiceModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (dto: CreateServiceDto) => Promise<void>
}

export function NewServiceModal({ isOpen, onClose, onSubmit }: NewServiceModalProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tier, setTier] = useState<ServiceTier>('standard')
  const [submitting, setSubmitting] = useState(false)
  const [problems, setProblems] = useState<FormProblem[]>([])

  useEscapeToClose(isOpen, onClose)
  useReturnFocus(isOpen)

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const found: FormProblem[] = []
    if (!name.trim()) found.push({ field: 'service-name', message: 'Enter a service name, for example "Identity management service".' })
    if (!description.trim()) found.push({ field: 'service-description', message: 'Enter a description of what the service does.' })
    if (found.length > 0) {
      setProblems(found)
      return
    }

    try {
      setSubmitting(true)
      setProblems([])
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        tier,
      })
      setName('')
      setDescription('')
      onClose()
    } catch (err: any) {
      setProblems([{ message: err.message || 'The service could not be registered. Check your connection and try again.' }])
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        aria-labelledby="service-modal-title"
        aria-modal="true"
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <div className="modal-header">
          <div>
            <span className="modal-eyebrow">Service catalog</span>
            <h2 id="service-modal-title">Register service</h2>
          </div>
          <button
            aria-label="Close modal"
            className="icon-btn"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} strokeWidth={1.75} />
          </button>
        </div>

        <ErrorSummary problems={problems} />

        <form noValidate onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="service-name">Service name *</label>
            <input
              autoFocus
              id="service-name"
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Identity management service"
              required
              value={name}
            />
          </div>

          <div className="form-group">
            <label htmlFor="service-tier">Tier *</label>
            <select
              id="service-tier"
              onChange={(e) => setTier(e.target.value as ServiceTier)}
              value={tier}
            >
              <option value="critical">Critical: customer facing, 99.99% SLA</option>
              <option value="standard">Standard: core features, 99.9% SLA</option>
              <option value="internal">Internal: developer tooling, 99.5% SLA</option>
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="service-description">Description *</label>
            <textarea
              id="service-description"
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this service do? Which APIs or queues does it handle?"
              required
              rows={3}
              value={description}
            />
          </div>

          <div className="modal-actions">
            <button className="btn btn-secondary" onClick={onClose} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" disabled={submitting} type="submit">
              {submitting ? 'Registering...' : 'Register service'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
