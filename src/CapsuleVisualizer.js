import * as THREE from 'three';

const vis_vert = `
uniform sampler2D uFluid;
varying float vIntensity;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPosition;

void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    
    vec4 instancePos = instanceMatrix[3]; 
    // Grid: 25 x 40. Range X: approx -12 to 12. Range Y: approx -20 to 20?
    // We need to match the actual grid generation logic.
    // Assuming world usage is roughly centered.
    vec2 fluidUv = (instancePos.xy / 20.0) + 0.5; // Remap world to 0..1
    
    vec4 fluidVal = texture2D(uFluid, fluidUv);
    
    // Density/Velocity magnitude governs the height
    float intensity = length(fluidVal.xy); 
    vIntensity = clamp(intensity * 2.5, 0.0, 1.0);
    
    vec3 pos = position;
    
    // User Spec: "Capsules are 45 degrees tilted".
    // "High value = long protruding".
    
    // We scale Y (length of capsule).
    float scaleFactor = 1.0 + vIntensity * 4.0;
    pos.y *= scaleFactor;
    
    // Offset so it grows from one end (the bottom)
    // Capsule height is 1.0 + 2*radius.
    // If we scale Y, we stretch it centered.
    // We want the base to stay fixed.
    // Center is 0. Base is approx -0.5 - radius.
    // Shift up by (scale-1) * (height/2)?
    float height = 1.0; 
    float shift = (scaleFactor - 1.0) * (height * 0.5);
    pos.y += shift;

    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
}
`;

const vis_frag = `
// Colors
uniform vec3 uColorLow;
uniform vec3 uColorMid;
uniform vec3 uColorHigh;

// Lighting params
uniform vec3 uLightPos;
uniform vec3 uViewPos; // Camera world pos

varying float vIntensity;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPosition;

void main() {
    // 1. Color Mixing based on Height (vIntensity and vUv.y)
    // Use smoothed intensity for the gradient
    // Also use vUv.y to make the tip brighter than the base?
    // "Low height: Dark Red, Mid: Orange, High: White"
    
    // Combine physical stretch intensity with local coordinate to get gradient along the capsule
    float heightMetric = vIntensity; 
    // Or better: mix of intensity and physical height Y? 
    // Let's stick to intensity as primary driver, maybe tip is brighter.
    
    float t = smoothstep(0.0, 1.0, heightMetric);
    
    vec3 color;
    if (t < 0.5) {
        color = mix(uColorLow, uColorMid, t * 2.0);
    } else {
        color = mix(uColorMid, uColorHigh, (t - 0.5) * 2.0);
    }
    
    // 2. Lighting (Phong/Blinn) to simulate Roughness 0.2 / Metalness 0.1
    // Glossy but not mirror.
    
    vec3 normal = normalize(vNormal);
    vec3 lightDir = normalize(vec3(0.0, 10.0, 10.0)); // Fixed top light
    vec3 viewDir = normalize(vViewPosition);
    
    // Diffuse
    float diff = max(dot(normal, lightDir), 0.0);
    
    // Specular (Blinn-Phong)
    vec3 halfDir = normalize(lightDir + viewDir);
    float specAngle = max(dot(normal, halfDir), 0.0);
    float specular = pow(specAngle, 64.0); // Shininess for roughness ~0.2
    
    // Metalness influence:
    // Non-metal has white specular. Metal has colored specular.
    // Metalness 0.1 is mostly dielectric.
    vec3 specColor = vec3(1.0); 
    
    vec3 finalColor = color * (0.2 + diff * 0.8) + specColor * specular * 0.5;
    
    // Add Gamma Correction
    // finalColor = pow(finalColor, vec3(1.0/2.2));
    
    gl_FragColor = vec4(finalColor, 1.0);
}
`;

export class CapsuleVisualizer {
    constructor(scene) {
        this.scene = scene;

        // Grid Spec: 25 x 40
        this.cols = 25;
        this.rows = 40;
        this.gridCount = this.cols * this.rows;

        this.initMesh();
    }

    initMesh() {
        // Spec: CapsuleGeometry(0.1, 1);
        const geometry = new THREE.CapsuleGeometry(0.1, 1.0, 4, 8);

        const material = new THREE.ShaderMaterial({
            uniforms: {
                uFluid: { value: null },
                uColorLow: { value: new THREE.Color(0x330000) }, // Dark Red
                uColorMid: { value: new THREE.Color(0xFF4500) }, // Vibrant Orange
                uColorHigh: { value: new THREE.Color(0xFFFFFF) }, // White
            },
            vertexShader: vis_vert,
            fragmentShader: vis_frag,
            // standard properties like side/transparent?
        });

        this.mesh = new THREE.InstancedMesh(geometry, material, this.gridCount);

        // Position Instances
        const dummy = new THREE.Object3D();
        let i = 0;

        // Spacing: tightly packed. 
        // Radius 0.1 -> Width 0.2. spacing should be ~0.25?
        const spacing = 0.3;

        const totalWidth = this.cols * spacing;
        const totalHeight = this.rows * spacing;

        for (let y = 0; y < this.rows; y++) {
            for (let x = 0; x < this.cols; x++) {
                const posX = (x - this.cols / 2) * spacing;
                const posY = (y - this.rows / 2) * spacing;

                // 2D Composition, but "Capsules are 45 degrees tilted".
                // In standard view:
                dummy.position.set(posX, posY, 0);

                // Tilt 45 degrees.
                // Rotate around X? Points up/down.
                dummy.rotation.x = Math.PI / 4;

                dummy.updateMatrix();
                this.mesh.setMatrixAt(i++, dummy.matrix);
            }
        }

        this.mesh.instanceMatrix.needsUpdate = true;
        this.scene.add(this.mesh);
    }

    update(fluidTexture) {
        if (this.mesh.material.uniforms.uFluid.value !== fluidTexture) {
            this.mesh.material.uniforms.uFluid.value = fluidTexture;
        }
    }
}
