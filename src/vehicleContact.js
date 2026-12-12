// Both the terrain shader and the parking slabs sample the live vehicle
// bounds from the same simulation. The fifth entry is the airship.
export function contactUniforms(vehicleUniforms) {
  return {
    uRealObbPos: vehicleUniforms.uRealObbPos,
    uRealObbRight: vehicleUniforms.uRealObbRight,
    uRealObbFwd: vehicleUniforms.uRealObbFwd,
    uRealObbUp: vehicleUniforms.uRealObbUp,
  };
}

export const VEHICLE_CONTACT_GLSL = /* glsl */ `
uniform vec4 uRealObbPos[5];
uniform vec4 uRealObbRight[5];
uniform vec4 uRealObbFwd[5];
uniform vec4 uRealObbUp[5];

float vehicleContact(vec3 worldPos, float dist) {
  // Ambient contact below road vehicles follows their actual pitch and
  // roll. Nothing is projected onto the valley when a vehicle takes off.
  if (dist < 68.0) {
    float shade = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 d = worldPos - uRealObbPos[i].xyz;
      if (uRealObbPos[i].w < 0.5 || dot(d, d) > 100.0) continue;
      vec2 local = vec2(dot(d, uRealObbRight[i].xyz), dot(d, uRealObbFwd[i].xyz));
      vec2 edge = abs(local) - vec2(uRealObbRight[i].w, uRealObbFwd[i].w);
      float gap = abs(dot(d, uRealObbUp[i].xyz) + uRealObbUp[i].w);
      float radius = length(max(edge + 0.24, 0.0));
      shade = max(shade, (1.0 - smoothstep(0.05, 0.66, radius)) * (1.0 - smoothstep(0.35, 1.55, gap)));
    }
    return 1.0 - 0.8 * shade * (1.0 - smoothstep(50.0, 68.0, dist));
  }
  return 1.0;
}
`;

// Paving is batched into the building. Transform its vertex positions
// before projection so the vehicle can drive off without leaving a decal.
export function receiveVehicleContact(material, vehicleUniforms, rockUniform) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, contactUniforms(vehicleUniforms));
    shader.uniforms.uPavingStone = rockUniform;
    const varying = 'varying vec3 vPavingPosition;\n';
    shader.vertexShader = varying + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvPavingPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    shader.fragmentShader = varying + 'uniform sampler2D uPavingStone;\n' + VEHICLE_CONTACT_GLSL + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec2 slab = vPavingPosition.xz / vec2(0.50, 0.36);
       vec2 joint = abs(fract(slab + 0.5) - 0.5);
       float edge = min(joint.x, joint.y);
       float aa = max(0.005, fwidth(edge));
       float grain = texture2D(uPavingStone, vPavingPosition.xz * 0.76).r;
       float grout = 1.0 - smoothstep(0.012 - aa, 0.012 + aa, edge);
       float close = 1.0 - smoothstep(9.0, 20.0, distance(cameraPosition, vPavingPosition));
       outgoingLight *= 1.0 + close * ((grain - 0.52) * 1.45 - 0.46 * grout);
       outgoingLight *= vehicleContact(vPavingPosition, distance(cameraPosition, vPavingPosition));
       #include <opaque_fragment>`,
    );
  };
}
