import { toast } from 'sonner'
import { refusalMessage } from './refusal'

/** A refused action's sentence as an error toast: the call every Unit 8 control makes. */
export function showRefusal(error: unknown, fallback?: string): void {
  toast.error(refusalMessage(error, fallback))
}
