import { providerGateway } from '../providers/provider-gateway'

export class ModelService {
  async listModels(): Promise<any> {
    const models = await providerGateway.listAllModels()
    return { success: true, models }
  }
}

export const modelService = new ModelService()
