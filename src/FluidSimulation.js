import * as THREE from 'three';
import { face_vert, splat_frag, advection_frag, divergence_frag, pressure_frag, gradientSubtract_frag } from './shaders.js';

export class FluidSimulation {
    constructor(renderer, size = 128) {
        this.renderer = renderer;
        this.size = size;

        // Fluid parameters
        this.dt = 0.016;
        this.dissipation = 0.96; // Slower decay for more flow
        this.pressureIterations = 20;
        this.curl = 30;
        this.splatRadius = 0.02; // Increased from 0.005

        this.initFBOs();
        this.initMaterials();
        this.initQuad();
    }

    initFBOs() {
        // Linear Float type is crucial for fluid simulation
        // Fallback to HalfFloatType if device doesn't support FloatType (most mobile)
        const type = THREE.FloatType;
        // Or check capabilities: renderer.extensions.get('EXT_color_buffer_float')

        const options = {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: type,
            depthBuffer: false,
            stencilBuffer: false,
        };

        this.fbo_velocity = this.createDoubleFBO(options);
        this.fbo_density = this.createDoubleFBO(options);
        this.fbo_divergence = new THREE.WebGLRenderTarget(this.size, this.size, options);
        this.fbo_pressure = this.createDoubleFBO(options);
    }

    createDoubleFBO(options) {
        return {
            read: new THREE.WebGLRenderTarget(this.size, this.size, options),
            write: new THREE.WebGLRenderTarget(this.size, this.size, options),
            swap: function () {
                let temp = this.read;
                this.read = this.write;
                this.write = temp;
            }
        };
    }

    initMaterials() {
        const texelSize = new THREE.Vector2(1.0 / this.size, 1.0 / this.size);

        this.mat_advection = new THREE.ShaderMaterial({
            uniforms: {
                uVelocity: { value: null },
                uSource: { value: null },
                texelSize: { value: texelSize },
                dt: { value: this.dt },
                dissipation: { value: this.dissipation }
            },
            vertexShader: face_vert,
            fragmentShader: advection_frag
        });

        this.mat_divergence = new THREE.ShaderMaterial({
            uniforms: {
                uVelocity: { value: null },
                texelSize: { value: texelSize }
            },
            vertexShader: face_vert,
            fragmentShader: divergence_frag
        });

        this.mat_pressure = new THREE.ShaderMaterial({
            uniforms: {
                uPressure: { value: null },
                uDivergence: { value: null },
                texelSize: { value: texelSize }
            },
            vertexShader: face_vert,
            fragmentShader: pressure_frag
        });

        this.mat_gradientSubtract = new THREE.ShaderMaterial({
            uniforms: {
                uPressure: { value: null },
                uVelocity: { value: null },
                texelSize: { value: texelSize }
            },
            vertexShader: face_vert,
            fragmentShader: gradientSubtract_frag
        });

        this.mat_splat = new THREE.ShaderMaterial({
            uniforms: {
                uTarget: { value: null },
                aspectRatio: { value: 1.0 },
                color: { value: new THREE.Vector3() },
                point: { value: new THREE.Vector2() },
                radius: { value: this.splatRadius }
            },
            vertexShader: face_vert,
            fragmentShader: splat_frag
        });
    }

    initQuad() {
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat_advection); // Mat will be swapped
        this.scene = new THREE.Scene();
        this.camera = new THREE.Camera(); // Identity camera
        this.scene.add(this.quad);
    }

    step(dt) {
        // 1. Advect Velocity
        // Input: Velocity Read, Output: Velocity Write
        // We advect velocity BY velocity
        this.mat_advection.uniforms.uVelocity.value = this.fbo_velocity.read.texture;
        this.mat_advection.uniforms.uSource.value = this.fbo_velocity.read.texture;
        this.mat_advection.uniforms.dt.value = dt;
        this.mat_advection.uniforms.dissipation.value = this.dissipation;
        this.render(this.mat_advection, this.fbo_velocity.write);
        this.fbo_velocity.swap();

        // 2. Advect Density (the fluid visual)
        // Input: Velocity Read, Density Read, Output: Density Write
        this.mat_advection.uniforms.uVelocity.value = this.fbo_velocity.read.texture;
        this.mat_advection.uniforms.uSource.value = this.fbo_density.read.texture;
        this.mat_advection.uniforms.dissipation.value = 0.97; // Decay density faster or distinct from velocity
        this.render(this.mat_advection, this.fbo_density.write);
        this.fbo_density.swap();

        // 3. Splat (if interaction)
        // Handled via external call `addSplat`

        // 4. Divergence
        this.mat_divergence.uniforms.uVelocity.value = this.fbo_velocity.read.texture;
        this.render(this.mat_divergence, this.fbo_divergence);

        // 5. Pressure (Jacobi)
        this.mat_pressure.uniforms.uDivergence.value = this.fbo_divergence.texture;
        let pressureRead = this.fbo_pressure.read;
        let pressureWrite = this.fbo_pressure.write;

        for (let i = 0; i < this.pressureIterations; i++) {
            this.mat_pressure.uniforms.uPressure.value = pressureRead.texture;
            this.render(this.mat_pressure, pressureWrite);

            // Swap manually
            let temp = pressureRead;
            pressureRead = pressureWrite;
            pressureWrite = temp;
        }
        this.fbo_pressure.read = pressureRead; // Ensure final state is in read
        this.fbo_pressure.write = pressureWrite;

        // 6. Gradient Subtract
        this.mat_gradientSubtract.uniforms.uPressure.value = this.fbo_pressure.read.texture;
        this.mat_gradientSubtract.uniforms.uVelocity.value = this.fbo_velocity.read.texture;
        this.render(this.mat_gradientSubtract, this.fbo_velocity.write);
        this.fbo_velocity.swap();

        // Ambient Motion (Random drops)
        if (Math.random() < 0.05) { // 5% chance per frame
            this.addSplat(
                Math.random(), Math.random(),
                (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5
            );
        }
    }

    addSplat(x, y, dx, dy) {
        // Splat Force into Velocity
        this.mat_splat.uniforms.uTarget.value = this.fbo_velocity.read.texture;
        this.mat_splat.uniforms.point.value.set(x, y);
        this.mat_splat.uniforms.color.value.set(dx, dy, 0.0).multiplyScalar(10.0); // Strength
        this.mat_splat.uniforms.radius.value = this.splatRadius;
        this.render(this.mat_splat, this.fbo_velocity.write);
        this.fbo_velocity.swap();

        // Splat Color/Density into Density
        this.mat_splat.uniforms.uTarget.value = this.fbo_density.read.texture;
        // White density for now, or maybe based on velocity direction?
        // Let's settle for white/bright density which drives the capsule height
        this.mat_splat.uniforms.color.value.set(1.0, 1.0, 1.0).multiplyScalar(0.5);
        this.render(this.mat_splat, this.fbo_density.write);
        this.fbo_density.swap();
    }

    render(material, target) {
        this.quad.material = material;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
    }
}
