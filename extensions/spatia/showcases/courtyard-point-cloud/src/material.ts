import { ShaderMaterial, type IUniform, type ShaderMaterialParameters } from 'three';

/** Keep each pass's uniform names and value types instead of Three's untyped dictionary. */
export class TypedShaderMaterial<U extends Record<string, IUniform<unknown>>> extends ShaderMaterial {
  declare uniforms: U;
  constructor(parameters: Omit<ShaderMaterialParameters, 'uniforms'> & { uniforms: U }) {
    super(parameters);
  }
}
