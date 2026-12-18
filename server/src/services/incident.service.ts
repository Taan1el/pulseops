import { IncidentRepository } from '../repositories/incident.repository.js'
import { ServiceRepository } from '../repositories/service.repository.js'
import { HttpError } from '../utils/http-error.js'
import { nextServiceStatusForSeverity } from '../../../shared/domain.js'
import type {
  AddIncidentUpdateDto,
  CreateIncidentDto,
  Incident,
  IncidentSeverity,
  IncidentStatus,
  IncidentUpdate,
} from '../../../shared/types.js'

export class IncidentService {
  constructor(
    private incidentRepo: IncidentRepository,
    private serviceRepo: ServiceRepository,
  ) {}

  getAllIncidents(filter?: { status?: any; serviceId?: number }): Incident[] {
    return this.incidentRepo.findAll(filter)
  }

  getIncidentById(id: number): Incident | undefined {
    return this.incidentRepo.findById(id)
  }

  createIncident(dto: CreateIncidentDto): Incident {
    const service = this.serviceRepo.findById(dto.serviceId)
    if (!service) {
      throw new HttpError(404, `Service with ID ${dto.serviceId} not found`)
    }

    const incident = this.incidentRepo.create(dto)

    // State machine: auto-update service status based on incident severity
    const nextStatus = nextServiceStatusForSeverity(service.status, dto.severity)
    if (nextStatus) {
      this.serviceRepo.updateStatus(service.id, nextStatus)
    }

    return incident
  }

  addUpdate(
    incidentId: number,
    dto: AddIncidentUpdateDto,
  ): { incident: Incident; update: IncidentUpdate } {
    const existing = this.incidentRepo.findById(incidentId)
    if (!existing) {
      throw new HttpError(404, `Incident with ID ${incidentId} not found`)
    }

    const update = this.incidentRepo.addUpdate({ incidentId, ...dto })

    // Reopening a resolved incident puts its severity back to work on the service.
    if (existing.status === 'resolved' && dto.status !== 'resolved') {
      this.applySeverityToService(existing.serviceId, existing.severity)
    }

    // If resolving, check if service has remaining active incidents
    if (dto.status === 'resolved') {
      const remainingActive = this.incidentRepo.countActiveByService(existing.serviceId)
      if (remainingActive === 0) {
        this.serviceRepo.updateStatus(existing.serviceId, 'operational')
      }
    }

    const updatedIncident = this.incidentRepo.findById(incidentId)!
    return { incident: updatedIncident, update }
  }

  updateIncident(
    id: number,
    patch: { title?: string; severity?: IncidentSeverity; status?: IncidentStatus },
  ): Incident {
    const existing = this.incidentRepo.findById(id)
    if (!existing) {
      throw new HttpError(404, `Incident with ID ${id} not found`)
    }

    this.incidentRepo.update(id, { title: patch.title, severity: patch.severity })

    if (patch.status !== undefined && patch.status !== existing.status) {
      // A status change belongs on the timeline, the same as one made through the updates route.
      this.addUpdate(id, { status: patch.status, message: `Status changed to ${patch.status}.` })
    } else if (patch.severity !== undefined && patch.severity !== existing.severity && existing.status !== 'resolved') {
      this.applySeverityToService(existing.serviceId, patch.severity)
    }

    return this.incidentRepo.findById(id)!
  }

  deleteIncident(id: number): void {
    const existing = this.incidentRepo.findById(id)
    if (!existing) {
      throw new HttpError(404, `Incident with ID ${id} not found`)
    }

    this.incidentRepo.delete(id)

    // Removing the last active incident restores the service, as resolving it would.
    if (existing.status !== 'resolved' && this.incidentRepo.countActiveByService(existing.serviceId) === 0) {
      this.serviceRepo.updateStatus(existing.serviceId, 'operational')
    }
  }

  private applySeverityToService(serviceId: number, severity: IncidentSeverity): void {
    const service = this.serviceRepo.findById(serviceId)
    if (!service) return
    const next = nextServiceStatusForSeverity(service.status, severity)
    if (next) this.serviceRepo.updateStatus(serviceId, next)
  }
}
