import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';

// Debug: Capture errors and show on screen to help user report verify
window.onerror = function (message, source, lineno, colno, error) {
    const errorDiv = document.createElement('div');
    errorDiv.style.position = 'fixed';
    errorDiv.style.top = '0';
    errorDiv.style.left = '0';
    errorDiv.style.width = '100%';
    errorDiv.style.backgroundColor = 'rgba(255,0,0,0.8)';
    errorDiv.style.color = 'white';
    errorDiv.style.padding = '20px';
    errorDiv.style.zIndex = '9999';
    errorDiv.style.fontFamily = 'monospace';
    errorDiv.innerHTML = `<h3>Error Detected</h3><p>${message}</p><p>${source}:${lineno}</p>`;
    document.body.appendChild(errorDiv);
};

// Scene 설정
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

// 1. 2D 뷰 (Orthographic Camera)
// 화면 비율에 맞춰 프러스텀 크기 설정
const aspect = window.innerWidth / window.innerHeight;
const frustumSize = 25; // 그리드 전체가 들어오도록 조절 필요
const camera = new THREE.OrthographicCamera(
    frustumSize * aspect / -2,
    frustumSize * aspect / 2,
    frustumSize / 2,
    frustumSize / -2,
    1,
    1000
);
// 정면에서 바라봄 (Top view or Front view depending on orientation)
// 그리드를 x, z 평면에 깔고 위에서 볼지(Top), x, y에 깔고 앞에서 볼지 결정.
// 기존 코드는 x, z 평면 배치 + 랜덤 회전이므로, 
// 2D Composition을 위해 카메라를 상단 약간 뒤쪽(Isometric 느낌) 또는 정면 배치.
// "2D로 바뀐" -> Ortho Front View가 가장 적합.
camera.position.set(0, 0, 100);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enableRotate = false; // 2D 뷰 고정 (원하면 true로)

const vertexShader = `
    uniform float uTime;
    uniform float uAmplitude;
    uniform float uFrequency;
    uniform float uComplexity; 
    uniform float uNoiseFrequency; // New: Controls scale of secondary wave
    
    varying vec3 vPosition;
    varying float vWave;
    varying vec2 vUv;
    varying float vIsTop;
    
// ... Shader ...
    void main() {
        vUv = uv;
        vIsTop = (normal.y > 0.9) ? 1.0 : 0.0;
        
        vec3 pos = position; 
        vec4 instancePos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        
        // --- Liquid Wave Calculation (Sum of Sines) ---
        float x = instancePos.x;
        float y = instancePos.y;
        float t = uTime;
        
        // 1. Primary Swell (Large, Slow)
        float wave1 = sin(x * uFrequency + t);
        
        // 2. Diagonal Flow (Crossing wave)
        float wave2 = cos((x * 0.7 + y * 0.7) * uFrequency + t * 0.8);
        
        // 3. Surface Detail / Turbulence
        float wave3 = sin(x * uNoiseFrequency * 0.5 + y * uNoiseFrequency * 0.3 + t * 1.5);
        
        // Combine
        float combinedWave = (wave1 + wave2) * 0.5 + (wave3 * uComplexity * 0.5);
        float wave = combinedWave; 
        
        // 2. Fixed Base Scaling
        float base = -0.7; 
        float heightFromBase = pos.y - base;
        
        // Scale Factor
        float scaleFactor = 0.1 + (wave + 1.2) * uAmplitude; 
        if (scaleFactor < 0.05) scaleFactor = 0.05;
        
        float newHeight = heightFromBase * scaleFactor;
        
        // Apply Scale
        pos.y = base + newHeight;
        
        // 3. Shear Transformation
        float shearFactor = 0.5; 
        float shearOffset = newHeight * shearFactor;
        
        pos.x += shearOffset;  
        pos.z -= shearOffset;  
        
        vPosition = instancePos.xyz;
        vWave = wave; 
        
        vec4 modelPosition = instanceMatrix * vec4(pos, 1.0);
        vec4 viewPosition = viewMatrix * modelPosition;
        vec4 projectedPosition = projectionMatrix * viewPosition;
        
        gl_Position = projectedPosition;
    }
`;

// ... Fragment Shader ... (Unchanged)
// (Match lines 130-165 in original if replacing whole block, but here I replace only Vertex Shader section first)
// Wait, replace_file_content replaces a block. I should target Vertex Shader carefully.

// Let's target animate loop separately or in one go if contiguous. They are not contiguous.
// I will do Vertex Shader first.


// Fragment Shader (Unchanged)
const fragmentShader = `
    uniform vec3 uColorBase;
    uniform vec3 uColorMid;
    uniform vec3 uColorTip;

    varying vec3 vPosition;
    varying float vWave;
    varying vec2 vUv;
    varying float vIsTop;
    
    void main() {
        float t = vUv.y;
        vec3 color;
        
        if (t < 0.5) {
            float f = t * 2.0;
            color = mix(vec3(0.0), uColorMid, pow(f, 0.8));
            if (t < 0.2) color = mix(vec3(0.0), color, t/0.2);
             color = mix(uColorBase, color, smoothstep(0.0, 0.5, t));
        } else {
            float f = (t - 0.5) * 2.0;
            color = mix(uColorMid, uColorTip, f);
        }
        
        if (t > 0.95) color += vec3(0.1);
        
        if (vIsTop > 0.5) {
            color = uColorTip;
        }
        
        float heightFade = smoothstep(-1.0, 0.5, vWave); 
        color *= (0.2 + 0.8 * heightFade); 
        
        gl_FragColor = vec4(color, 1.0);
    }
`;

// Material 생성
const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
        uTime: { value: 0 },
        uAmplitude: { value: 1.0 },
        uFrequency: { value: 0.4 },
        uComplexity: { value: 0.0 },
        uNoiseFrequency: { value: 3.0 }, // Default high freq (small noise)
        uColorBase: { value: new THREE.Color(0x000033) },
        uColorMid: { value: new THREE.Color(0x66ccff) },
        uColorTip: { value: new THREE.Color(0xfffce5) }
    },
    side: THREE.DoubleSide
});

// ... Geometry ...
// (Moved below)

// 2. Geometry & Grid Setup
// User requested "Perfect Cylinder", not Capsule.
// Previous Capsule total height was approx 1.4 (1.0 length + 2*0.2 radius).
// CylinderGeometry(radiusTop, radiusBottom, height, radialSegments)
const geometry = new THREE.CylinderGeometry(0.2, 0.2, 1.4, 32);
const cols = 20;
const rows = 40;
const count = cols * rows; // 800
const instancedMesh = new THREE.InstancedMesh(geometry, material, count);

const spacing = 0.6; // 간격 (radius * 2 + margin) -> 0.4 + 0.2 = 0.6
const dummy = new THREE.Object3D();

let index = 0;
// 2D 뷰를 위해 X, Y 평면에 배치 (그리드가 화면에 꽉 차게)
// Z는 0.
for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
        dummy.position.set(
            (x - cols / 2) * spacing + spacing / 2,
            (y - rows / 2) * spacing + spacing / 2,
            0
        );

        // 3. 45도 각도로 기울이기 -> Oblique Projection Style
        // User wants Top Face filtering screen.
        // We rotate Cylinder X=90 so Axis aligns with Depth (Z).
        // Vertex Shader handles shear.

        dummy.rotation.set(Math.PI / 2, 0, 0);

        dummy.updateMatrix();
        instancedMesh.setMatrixAt(index++, dummy.matrix);
    }
}

instancedMesh.instanceMatrix.needsUpdate = true;
scene.add(instancedMesh);

// 4. 프레임 (Thin Rectangular Frame)
// Grid Size: cols * spacing, rows * spacing
const frameWidth = cols * spacing + 1.0; // 여유분
const frameHeight = rows * spacing + 1.0;
const frameGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(frameWidth, frameHeight));
const frameMat = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 });
const frame = new THREE.LineSegments(frameGeo, frameMat);
scene.add(frame);


// 조명
const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambientLight);

const directionalLight = new THREE.DirectionalLight(0xffffff, 1.0);
directionalLight.position.set(5, 5, 10);
scene.add(directionalLight);

// 애니메이션 루프
const clock = new THREE.Clock();

// --- Dynamic Transitions ---
const palettes = [
    // 0. Default Sky (User Requested Default)
    { name: "Default Sky", base: "#000033", mid: "#66ccff", tip: "#fffce5" },

    // 1. Classic Magma
    { name: "Magma Refined", base: "#1a0500", mid: "#cd4100", tip: "#ffebd7" },

    // 2. Deep Ocean
    { name: "Deep Ocean", base: "#010b14", mid: "#2c5f85", tip: "#e3f2fd" },

    // 3. Antique Gold
    { name: "Antique Gold", base: "#1c1405", mid: "#c59d5f", tip: "#fefee0" },

    // 4. Forest Moss
    { name: "Forest Moss", base: "#0a140a", mid: "#556b2f", tip: "#e8f5e9" },

    // 5. Terracotta
    { name: "Terracotta", base: "#1a0b08", mid: "#a0522d", tip: "#fae6df" },

    // 6. Royal Velvet
    { name: "Royal Velvet", base: "#14051a", mid: "#6a2c70", tip: "#f3e5f5" },

    // 7. Slate Grey
    { name: "Slate Grey", base: "#080f12", mid: "#546e7a", tip: "#eceff1" },

    // 8. Vintage Copper
    { name: "Vintage Copper", base: "#1a0a05", mid: "#b87333", tip: "#fff0e0" },

    // 9. Midnight Teal
    { name: "Midnight Teal", base: "#001214", mid: "#00695c", tip: "#e0f2f1" },

    // 10. Rosewood
    { name: "Rosewood", base: "#1a0505", mid: "#8b454e", tip: "#ffeef0" },

    // 11. Charcoal Noir
    { name: "Charcoal Noir", base: "#050505", mid: "#424242", tip: "#f5f5f5" },

    // 12. Sand Dune
    { name: "Sand Dune", base: "#1a120b", mid: "#c2b280", tip: "#faf0e6" },

    // 13. Olive Drab
    { name: "Olive Drab", base: "#111408", mid: "#6b8e23", tip: "#fafff0" },

    // 14. Stormy Sky
    { name: "Stormy Sky", base: "#0a0e14", mid: "#607d8b", tip: "#e1f5fe" },

    // 15. Wine Burgundy
    { name: "Wine Burgundy", base: "#140003", mid: "#800020", tip: "#fff0f5" },

    // 16. Coffee Roast
    { name: "Coffee Roast", base: "#120804", mid: "#6f4e37", tip: "#fff8e7" },

    // 17. Industrial Steel
    { name: "Industrial Steel", base: "#05080a", mid: "#708090", tip: "#f0f8ff" },

    // 18. Muted Coral
    { name: "Muted Coral", base: "#1a0805", mid: "#cd5b45", tip: "#fff1eb" },

    // 19. Deep Amethyst
    { name: "Deep Amethyst", base: "#0f0514", mid: "#5d3fd3", tip: "#f3e5f5" },

    // 20. Glacial Blue
    { name: "Glacial Blue", base: "#051014", mid: "#5f9ea0", tip: "#f0ffff" }
];

// Target State
let targetParams = {
    amplitude: 1.0,
    frequency: 0.4,
    complexity: 0.0,
    viscosity: 0.5, // 0.0 ~ 1.0
    damping: 0.95,  // 0.9 ~ 0.99
    noiseScale: 1.0, // Large (>1) means smooth/big noise. Small (<1) means tight noise.
    colorBase: new THREE.Color(palettes[0].base),
    colorMid: new THREE.Color(palettes[0].mid),
    colorTip: new THREE.Color(palettes[0].tip),
    paletteName: palettes[0].name
};

// Current State (for Lerping)
let currentParams = { ...targetParams };
// Need separate instances for colors to avoid reference issues
currentParams.colorBase = targetParams.colorBase.clone();
currentParams.colorMid = targetParams.colorMid.clone();
currentParams.colorTip = targetParams.colorTip.clone();

let timeMultiplier = 1.0;
let lastChangeTime = 0;
const CHANGE_INTERVAL = 8.0; // Seconds (Updated to 8s)

// --- Stats UI Interface ---
const statsDiv = document.createElement('div');
statsDiv.style.position = 'fixed';
statsDiv.style.bottom = '20px';
statsDiv.style.left = '20px';
statsDiv.style.color = 'rgba(255, 255, 255, 0.8)';
statsDiv.style.fontFamily = 'monospace';
statsDiv.style.fontSize = '12px';
statsDiv.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
statsDiv.style.padding = '10px';
statsDiv.style.borderRadius = '4px';
statsDiv.style.pointerEvents = 'none'; // Click-through
statsDiv.style.lineHeight = '1.5';
document.body.appendChild(statsDiv);

function updateStats() {
    // Determine current palette name based on color match (approximate)
    // Or just show parameters.
    const html = `
        <strong>Parameters (Real-time)</strong><br>
        Amplitude: ${currentParams.amplitude.toFixed(2)}<br>
        Frequency: ${currentParams.frequency.toFixed(2)}<br>
        Complexity: ${currentParams.complexity.toFixed(2)}<br>
        Viscosity: ${currentParams.viscosity.toFixed(2)}<br>
        Damping: ${currentParams.damping.toFixed(3)}<br>
        Noise Scale: ${currentParams.noiseScale.toFixed(2)}<br>
        Speed Boost: ${timeMultiplier.toFixed(2)}x
    `;
    statsDiv.innerHTML = html;
}

const fps = 60;
const interval = 1000 / fps;
let then = Date.now();

function animate() {
    requestAnimationFrame(animate);

    // FPS Limit Logic
    const now = Date.now();
    const elapsed = now - then;

    if (elapsed < interval) return; // Skip frame

    // Adjust 'then' to target time, not just 'now', to avoid drift
    then = now - (elapsed % interval);

    // Time Logic
    // We use fixed delta for physics consistency if limiting FPS, 
    // or just clock.getDelta(). 
    // Since we skip frames, clock.getDelta() might return larger values.
    // Let's stick to clock for simplicity but cap it.
    let delta = clock.getDelta();
    // If we skipped many frames (e.g. background tab), delta huge. Cap it.
    if (delta > 0.1) delta = 0.1;

    const elapsedTime = clock.getElapsedTime();

    // 1. Trigger Change every 8 seconds
    if (elapsedTime - lastChangeTime > CHANGE_INTERVAL) {
        lastChangeTime = elapsedTime;

        // Randomize Targets (LIQUID TUNED)
        // Viscosity: Bias towards high (0.5 ~ 1.0)
        targetParams.viscosity = 0.5 + Math.random() * 0.5;

        // Damping: 0.9 ~ 0.99
        targetParams.damping = 0.9 + Math.random() * 0.09;

        // Amplitude: 0.5 ~ 1.5
        targetParams.amplitude = 0.5 + Math.random() * 1.0;

        // Frequency: Bias towards lower (0.1 ~ 0.5)
        targetParams.frequency = 0.1 + Math.random() * 0.4;

        // Complexity: 0.0 ~ 0.6
        targetParams.complexity = Math.random() * 0.6;

        // Noise Scale: 0.5 ~ 3.0
        targetParams.noiseScale = 0.5 + Math.random() * 2.5;

        const pal = palettes[Math.floor(Math.random() * palettes.length)];
        targetParams.colorBase.set(pal.base);
        targetParams.colorMid.set(pal.mid);
        targetParams.colorTip.set(pal.tip);
        targetParams.paletteName = pal.name;

        // Boost Speed!
        timeMultiplier = 5.0;
    }

    // 2. Interpolate Params (Ease out)
    const lerpFactor = delta * 2.0;

    currentParams.amplitude += (targetParams.amplitude - currentParams.amplitude) * lerpFactor;
    currentParams.frequency += (targetParams.frequency - currentParams.frequency) * lerpFactor;
    currentParams.complexity += (targetParams.complexity - currentParams.complexity) * lerpFactor;

    currentParams.viscosity += (targetParams.viscosity - currentParams.viscosity) * lerpFactor;
    currentParams.damping += (targetParams.damping - currentParams.damping) * lerpFactor;
    currentParams.noiseScale += (targetParams.noiseScale - currentParams.noiseScale) * lerpFactor;

    currentParams.colorBase.lerp(targetParams.colorBase, lerpFactor);
    currentParams.colorMid.lerp(targetParams.colorMid, lerpFactor);
    currentParams.colorTip.lerp(targetParams.colorTip, lerpFactor);

    // 3. Relax Speed Boost
    let decayRate = (1.0 - currentParams.damping) * 10.0;
    if (decayRate < 0.1) decayRate = 0.1;

    timeMultiplier += (1.0 - timeMultiplier) * delta * decayRate;

    // 4. Update Uniforms
    // Safety check for uComplexity (User reported undefined error)
    if (!material.uniforms.uComplexity) material.uniforms.uComplexity = { value: 0.0 };
    if (!material.uniforms.uNoiseFrequency) material.uniforms.uNoiseFrequency = { value: 1.0 };

    material.uniforms.uAmplitude.value = currentParams.amplitude;
    material.uniforms.uFrequency.value = currentParams.frequency;
    material.uniforms.uComplexity.value = currentParams.complexity;

    // Map Noise Scale to Frequency (Inverse)
    // noiseScale 3.0 (Big) -> freq small (~1.0).
    // noiseScale 0.5 (Small) -> freq large (~6.0).
    material.uniforms.uNoiseFrequency.value = 3.0 / currentParams.noiseScale;

    material.uniforms.uColorBase.value.copy(currentParams.colorBase);
    material.uniforms.uColorMid.value.copy(currentParams.colorMid);
    material.uniforms.uColorTip.value.copy(currentParams.colorTip);

    // Map Viscosity to Base Speed
    // Viscosity 1.0 -> Speed 0.1 (Slow).
    // Viscosity 0.0 -> Speed 1.5 (Fast).
    const baseSpeed = 1.5 - (currentParams.viscosity * 1.4);

    // Final speed applied
    const currentSpeed = baseSpeed * timeMultiplier;

    // Accumulate time with variable speed
    // material.uniforms.uTime.value = elapsedTime; // This is linear.
    // We need integrated time for variable speed.
    // Or just simple increment:
    if (material.uniforms.uTime) {
        material.uniforms.uTime.value += delta * currentSpeed;
    }

    // Update Stats
    updateStats();

    controls.update();
    renderer.render(scene, camera);
}

// Initialize clock to start animation correctly
// ... clock is already init above ...

animate();

// 반응형 (Orthographic)
window.addEventListener('resize', () => {
    const aspect = window.innerWidth / window.innerHeight;

    camera.left = -frustumSize * aspect / 2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = -frustumSize / 2;

    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
