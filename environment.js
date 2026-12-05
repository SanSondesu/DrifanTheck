/* environment.js: feature functions using shared app.js state. */
/* 水面から海底へ差し込む光芒。海底観察時のみ表示し、昼夜で色と強さを変える。 */
let underwaterRayMaterial = null;
let underwaterRayMeshes = [];
const underwaterRayLightDirection = new THREE.Vector3(0.25, 0.92, -0.28);

function createUnderwaterLightRays() {
    if (!scene || underwaterRayMaterial) return;

    // 光芒は円錐の側面ではなく、UVで幅を制御できる両面ビーム面として描く。
    // 旧CylinderGeometryは表面のradial値が常に外周=1となり、softEdgeで全画素が消えていた。
    const geometry = new THREE.PlaneGeometry(5.2, 10, 1, 24);
    underwaterRayMaterial = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(0xbceeff) },
            uStrength: { value: 0.42 },
            uReveal: { value: 0 }
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform vec3 uColor;
            uniform float uStrength;
            uniform float uReveal;
            varying vec2 vUv;
            void main() {
                // UV.y=0は海底側の広い端、UV.y=1は水面側の細い光源側。
                float along = clamp(vUv.y, 0.0, 1.0);
                float lateral = abs(vUv.x - 0.5) * 2.0;
                float beamWidth = mix(0.48, 0.105, along);
                float softEdge = 1.0 - smoothstep(beamWidth * 0.48, beamWidth, lateral);
                float endFade = smoothstep(0.0, 0.10, along)
                              * (1.0 - smoothstep(0.90, 1.0, along));
                float core = 0.72 + 0.28 * (1.0 - smoothstep(0.0, beamWidth, lateral));
                float broadVariation = 0.82 + 0.12 * sin(uTime * 0.43 + vUv.x * 8.0 + along * 2.2);
                float fineVariation = 0.94 + 0.06 * sin(uTime * 0.71 + along * 18.0 + vUv.x * 13.0);
                float alpha = softEdge * endFade * core * broadVariation * fineVariation
                            * uStrength * uReveal * 0.62;
                if (alpha < 0.002) discard;
                gl_FragColor = vec4(uColor * (0.88 + 0.12 * fineVariation), alpha);
            }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false
    });

    // 岩の周囲・初期カメラの視野にも光芒が入るよう、近景から遠景へ重ねて配置。
    const placements = [
        [-8, -5, 1.02], [-5, 3, 0.92], [-2, -8, 0.86],
        [2, -4, 1.12], [6, 1, 0.96], [8, 7, 0.88],
        [-9, 8, 0.90], [0, 8, 1.04], [4, 5, 0.94],
        [-13, -12, 0.92], [13, -7, 1.0], [12, 12, 0.90],
        [-15, 2, 0.84], [1, -14, 0.88], [16, 4, 0.86],
        [-4, 14, 0.90], [9, -14, 0.82], [-12, 13, 0.86]
    ];
    underwaterRayMeshes = [];
    placements.forEach(([x, z, scale], index) => {
        const ray = new THREE.Group();
        ray.position.set(x, -4.4, z);
        ray.scale.setScalar(scale);
        // 直交する2枚の薄い光幕を重ね、カメラの向きに依存せず光芒を視認できるようにする。
        const sheetA = new THREE.Mesh(geometry, underwaterRayMaterial);
        const sheetB = new THREE.Mesh(geometry, underwaterRayMaterial);
        sheetB.rotation.y = Math.PI * 0.5;
        for (const sheet of [sheetA, sheetB]) {
            sheet.renderOrder = 2;
            sheet.frustumCulled = false;
            ray.add(sheet);
        }
        ray.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            underwaterRayLightDirection
        );
        ray.visible = false;
        ray.userData.rayPhase = index * 1.73;
        scene.add(ray);
        underwaterRayMeshes.push(ray);
    });
}

function updateUnderwaterLightRays(time) {
    if (!underwaterRayMaterial) return;
    underwaterRayMaterial.uniforms.uTime.value = time;
    const reveal = (typeof isSeabedViewActive !== 'undefined' && isSeabedViewActive)
        ? (SEABED_VIEW_REVEAL ? SEABED_VIEW_REVEAL.value : 1) : 0;
    underwaterRayMaterial.uniforms.uReveal.value = THREE.MathUtils.clamp(reveal, 0, 1);
    underwaterRayMeshes.forEach(ray => {
        ray.visible = reveal > 0.005;
        // 光芒は水面の揺れに合わせて、ごく小さく異なる周期で傾きを変える。
        const phase = ray.userData.rayPhase || 0;
        const tiltX = Math.sin(time * 0.17 + phase) * 0.018;
        const tiltZ = Math.cos(time * 0.14 + phase * 0.8) * 0.018;
        const direction = underwaterRayLightDirection.clone();
        direction.x += tiltX;
        direction.z += tiltZ;
        direction.normalize();
        ray.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    });
}

        function createSunAndMoon() {
            const sunGeo = new THREE.SphereGeometry(35, 32, 32); 
            const sunMat = new THREE.MeshBasicMaterial({
                color: 0xffffee,
                transparent: true,
                opacity: 1,
                fog: false
            });
            sunMesh = new THREE.Mesh(sunGeo, sunMat);
            scene.add(sunMesh);

            const moonGeo = new THREE.SphereGeometry(35, 32, 32);
            const moonMat = new THREE.MeshBasicMaterial({
                color: 0xeeffff,
                transparent: true,
                opacity: 0,
                fog: false
            });
            moonMesh = new THREE.Mesh(moonGeo, moonMat);
            scene.add(moonMesh);
        }

        function createStars() {
            const starsGeometry = new THREE.BufferGeometry();
            const starsCount = DrifanConfig.population.stars; 
            const posArray = new Float32Array(starsCount * 3);
            const colorArray = new Float32Array(starsCount * 3);
            const sizeArray = new Float32Array(starsCount);
            const phaseArray = new Float32Array(starsCount);

            for(let i = 0; i < starsCount; i++) {
                let x, y, z;
                do {
                    x = (Math.random() - 0.5) * 2;
                    y = (Math.random() - 0.5) * 2;
                    z = (Math.random() - 0.5) * 2;
                } while (y < 0.05 || (x*x + y*y + z*z) > 1);
                
                const baseDist = 1500 + Math.random() * 1500;
                const normalize = baseDist / Math.sqrt(x*x + y*y + z*z);
                
                posArray[i*3] = x * normalize;
                posArray[i*3+1] = y * normalize;
                posArray[i*3+2] = z * normalize;
                
                const starType = Math.random();
                let color = new THREE.Color();
                if(starType > 0.90) color.setHex(0xb0d5ff); 
                else if(starType > 0.75) color.setHex(0xffe2be); 
                else if(starType > 0.50) color.setHex(0xffffff); 
                else color.setHex(0x88bbff); 
                
                const brightness = 0.15 + Math.random() * 0.35;
                colorArray[i*3] = color.r * brightness;
                colorArray[i*3+1] = color.g * brightness;
                colorArray[i*3+2] = color.b * brightness;
                
                sizeArray[i] = 1.5 + Math.random() * 3.5;
                phaseArray[i] = Math.random() * Math.PI * 2;
            }

            starsGeometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
            starsGeometry.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
            starsGeometry.setAttribute('size', new THREE.BufferAttribute(sizeArray, 1));
            starsGeometry.setAttribute('phase', new THREE.BufferAttribute(phaseArray, 1));

            const starsMaterial = new THREE.ShaderMaterial({
                uniforms: {
                    time: { value: 0 },
                    globalOpacity: { value: 0 },
                    pixelRatio: { value: renderer.getPixelRatio() }
                },
                vertexShader: `
                    attribute float size;
                    attribute float phase;
                    varying vec3 vColor;
                    varying float vPhase;
                    uniform float pixelRatio;
                    
                    void main() {
                        vColor = color;
                        vPhase = phase;
                        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                        gl_PointSize = size * pixelRatio * (800.0 / -mvPosition.z);
                        gl_Position = projectionMatrix * mvPosition;
                    }
                `,
                fragmentShader: `
                    uniform float time;
                    uniform float globalOpacity;
                    varying vec3 vColor;
                    varying float vPhase;
                    
                    void main() {
                        float twinkle = (sin(time * 2.5 + vPhase) + 1.0) * 0.5;
                        float alpha = (0.3 + 0.7 * twinkle) * globalOpacity;
                        
                        vec2 coord = gl_PointCoord - vec2(0.5);
                        if(length(coord) > 0.5) discard;
                        
                        float dist = length(coord);
                        float core = smoothstep(0.5, 0.0, dist);
                        vec3 finalColor = mix(vColor, vec3(1.0), core * 0.8);
                        
                        gl_FragColor = vec4(finalColor, alpha * core * 0.6);
                    }
                `,
                transparent: true,
                vertexColors: true,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                fog: false
            });

            stars = new THREE.Points(starsGeometry, starsMaterial);
            scene.add(stars);
        }

        function createShootingStar() {
            const geometry = new THREE.BufferGeometry();
            const positions = new Float32Array(6); 
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

            const material = new THREE.LineBasicMaterial({
                color: 0xddf4ff,
                transparent: true,
                opacity: 0,
                blending: THREE.AdditiveBlending,
                fog: false
            });

            shootingStar = new THREE.Line(geometry, material);
            scene.add(shootingStar);
        }

        function createParticleTexture() {
            const canvas = document.createElement('canvas');
            canvas.width = 32; canvas.height = 32;
            const ctx = canvas.getContext('2d');
            const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
            grad.addColorStop(0, 'rgba(255, 230, 180, 1)');
            grad.addColorStop(0.3, 'rgba(255, 150, 50, 0.8)');
            grad.addColorStop(1, 'rgba(255, 100, 0, 0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 32, 32);
            particleTexture = new THREE.CanvasTexture(canvas);
        }

        function createBioluminescence() {
            const count = 1000;
            const geo = new THREE.BufferGeometry();
            const positions = new Float32Array(count * 3);
            const phases = new Float32Array(count);

            for (let i = 0; i < count; i++) {
                positions[i * 3] = (Math.random() - 0.5) * 400; 
                positions[i * 3 + 1] = 0; 
                positions[i * 3 + 2] = (Math.random() - 0.5) * 300 - 50; 
                phases[i] = Math.random() * Math.PI * 2;
            }
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geo.setAttribute('phase', new THREE.BufferAttribute(phases, 1));

            const canvas = document.createElement('canvas');
            canvas.width = 16;
            canvas.height = 16;
            const ctx = canvas.getContext('2d');
            const grad = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
            grad.addColorStop(0, 'rgba(180, 230, 255, 1)');
            grad.addColorStop(0.4, 'rgba(100, 200, 255, 0.9)');
            grad.addColorStop(1, 'rgba(0, 80, 150, 0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 16, 16);
            const tex = new THREE.CanvasTexture(canvas);

            const mat = new THREE.ShaderMaterial({
                uniforms: {
                    time: { value: 0 },
                    globalOpacity: { value: 0 },
                    waterLevel: { value: water ? water.position.y : 0 },
                    map: { value: tex }
                },
                vertexShader: `
                    attribute float phase;
                    varying float vPhase;
                    uniform float time;
                    uniform float waterLevel;
                    void main() {
                        vPhase = phase;
                        vec3 pos = position;
                        float driftX = sin(time * 0.3 + phase * 2.0) * 3.0;
                        float driftZ = cos(time * 0.25 + phase * 1.5) * 3.0;
                        pos.x += driftX;
                        pos.z += driftZ;
                        pos.y = waterLevel + sin(pos.x * 0.15 + time * 1.5 + phase) * 0.15 + cos(pos.z * 0.15 + time * 1.2) * 0.15 - 0.05;
                        
                        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
                        gl_PointSize = 20.0 * (10.0 / -mvPosition.z);
                        gl_Position = projectionMatrix * mvPosition;
                    }
                `,
                fragmentShader: `
                    uniform sampler2D map;
                    uniform float time;
                    uniform float globalOpacity;
                    varying float vPhase;
                    void main() {
                        float alpha = (sin(time * 2.5 + vPhase) * 0.4 + 0.6) * globalOpacity * 1.5;
                        vec4 texColor = texture2D(map, gl_PointCoord);
                        gl_FragColor = vec4(texColor.rgb, texColor.a * alpha);
                    }
                `,
                blending: THREE.AdditiveBlending,
                transparent: true,
                depthWrite: false
            });

            bioluminescence = new THREE.Points(geo, mat);
            scene.add(bioluminescence);
        }

        function createWhale() {
            whaleGroup = new THREE.Group();

            // 丸い背中だけでなく、頭から尾柄まで続く流線形の全身を作る。
            const whaleBodyMat = new THREE.MeshStandardMaterial({
                color: 0x263d50, roughness: 0.86, metalness: 0.02
            });
            const whaleBellyMat = new THREE.MeshStandardMaterial({
                color: 0x9aa8ad, roughness: 0.94, metalness: 0.0
            });
            const finMat = whaleBodyMat;

            const bodyGeo = new THREE.SphereGeometry(1, 40, 28);
            bodyGeo.scale(12.5, 5.2, 34);
            const body = new THREE.Mesh(bodyGeo, whaleBodyMat);
            body.position.z = -1.5;
            whaleGroup.add(body);

            // 腹側の淡い色。胴体に沿う控えめな面として重ねる。
            const bellyGeo = new THREE.SphereGeometry(1, 32, 20);
            bellyGeo.scale(8.6, 1.15, 25);
            const belly = new THREE.Mesh(bellyGeo, whaleBellyMat);
            belly.position.set(0, -3.55, -1.5);
            whaleGroup.add(belly);

            // 胸びれは左右に一対。先端を細く見せるため、楕円体を少し後方へ傾ける。
            for (const side of [-1, 1]) {
                const flipperGeo = new THREE.SphereGeometry(1, 24, 16);
                flipperGeo.scale(2.15, 0.62, 10.5);
                const flipper = new THREE.Mesh(flipperGeo, finMat);
                flipper.position.set(side * 10.0, -1.6, -5.5);
                flipper.rotation.y = side * -0.22;
                flipper.rotation.x = -0.08;
                whaleGroup.add(flipper);

                // 目は小さく、頭部の両側に配置。
                const eye = new THREE.Mesh(
                    new THREE.SphereGeometry(0.34, 12, 10),
                    new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.55 })
                );
                eye.position.set(side * 10.7, 0.55, -27.0);
                whaleGroup.add(eye);
            }

            // 背びれは小さな三角形の稜線として表現。
            const dorsalShape = new THREE.Shape();
            dorsalShape.moveTo(-2.1, 0);
            dorsalShape.quadraticCurveTo(-0.7, 1.2, 0.5, 4.2);
            dorsalShape.quadraticCurveTo(0.8, 1.0, 2.2, 0);
            dorsalShape.closePath();
            const dorsalGeo = new THREE.ExtrudeGeometry(dorsalShape, {
                depth: 0.75, bevelEnabled: true, bevelSegments: 2,
                steps: 1, bevelSize: 0.18, bevelThickness: 0.16
            });
            const dorsal = new THREE.Mesh(dorsalGeo, finMat);
            dorsal.position.set(-0.35, 4.0, 3.5);
            dorsal.rotation.x = -Math.PI / 2;
            whaleGroup.add(dorsal);

            // 尾柄と左右に広がる水平な尾びれ（フルーク）。
            const peduncleGeo = new THREE.SphereGeometry(1, 20, 14);
            peduncleGeo.scale(3.2, 1.8, 8.0);
            const peduncle = new THREE.Mesh(peduncleGeo, finMat);
            peduncle.position.set(0, 0, 30.0);
            whaleGroup.add(peduncle);

            for (const side of [-1, 1]) {
                const flukeGeo = new THREE.SphereGeometry(1, 24, 16);
                flukeGeo.scale(7.8, 0.72, 4.8);
                const fluke = new THREE.Mesh(flukeGeo, finMat);
                fluke.position.set(side * 6.0, 0.15, 35.0);
                fluke.rotation.y = side * -0.18;
                fluke.rotation.z = side * 0.08;
                whaleGroup.add(fluke);
            }

            whaleGroup.visible = false;
            scene.add(whaleGroup);
        }

        function createBirds() {
            birdsGroup = new THREE.Group();
            const mat = new THREE.MeshBasicMaterial({ color: 0x050505, side: THREE.DoubleSide, transparent: true, opacity: 0, fog: true });
            
            const wingGeo = new THREE.BufferGeometry();
            const vertices = new Float32Array([
                0, 0, -1.5,    // 頭側 (-Z方向が正面)
                0, 0, 0.5,     // 尻尾側 (+Z)
                4, 0, 0        // 翼の先端 (+X)
            ]);
            wingGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
            wingGeo.computeVertexNormals();

            for (let i = 0; i < 7; i++) {
                const bird = new THREE.Group();
                
                const rightWing = new THREE.Mesh(wingGeo, mat);
                const leftWing = new THREE.Mesh(wingGeo, mat);
                leftWing.scale.x = -1;
                
                bird.add(rightWing);
                bird.add(leftWing);
                
                bird.userData = {
                    rightWing: rightWing,
                    leftWing: leftWing,
                    phase: Math.random() * Math.PI * 2,
                    flapSpeed: 10.0 + Math.random() * 5.0,
                    baseY: (Math.random() - 0.5) * 80,
                    orbitRadius: 150 + Math.random() * 120,
                    orbitSpeed: 0.15 + Math.random() * 0.1,
                    orbitPhase: Math.random() * Math.PI * 2,
                    mat: mat
                };
                
                birdsGroup.add(bird);
            }
            
            // 西の空高くに配置
            birdsGroup.position.set(400, 250, 0); 
            scene.add(birdsGroup);
        }

        function triggerWhale(now) {
            isWhaleActive = true;
            whaleStartTime = now;
            lastWhaleTime = now;
            
            const angle = (Math.random() - 0.5) * Math.PI * 0.8 + Math.PI; 
            const dist = 700 + Math.random() * 500; 
            
            whaleGroup.position.set(Math.sin(angle) * dist, -15, Math.cos(angle) * dist);
            whaleGroup.rotation.y = angle + Math.PI / 2;
            whaleGroup.userData.hasSung = false;
            whaleGroup.visible = true;
        }

        function updateWhale(now) {
            if (!whaleGroup) return;
            
            if (!isWhaleActive) {
                if (now - lastWhaleTime > nextWhaleInterval) {
                    triggerWhale(now);
                    nextWhaleInterval = 45000 + Math.random() * 30000; 
                }
                return;
            }
            
            const elapsed = (now - whaleStartTime) * 0.001;
            const t = elapsed / WHALE_DURATION;
            
            if (t >= 1.0) {
                isWhaleActive = false;
                whaleGroup.visible = false;
                return;
            }
            
            const height = Math.sin(t * Math.PI) * 16 - 15;
            whaleGroup.position.y = height;
            whaleGroup.translateZ(-0.6); 
            whaleGroup.rotation.x = Math.cos(t * Math.PI) * 0.2; 
            
            if (elapsed >= 4.0 && elapsed < 4.1 && !whaleGroup.userData.hasSung) {
                playWhaleSound();
                spawnWhaleSpout(whaleGroup.position);
                whaleGroup.userData.hasSung = true;
            }
        }

        function spawnWhaleSpout(originPos) {
            const count = 40;
            for (let i = 0; i < count; i++) {
                const mat = new THREE.MeshBasicMaterial({
                    color: 0xffffff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending
                });
                const mesh = new THREE.Mesh(particleGeo, mat);
                
                mesh.position.copy(originPos);
                mesh.position.z -= 15; 
                mesh.position.y += 2;
                
                const vx = (Math.random() - 0.5) * 0.6;
                const vy = 1.5 + Math.random() * 2.0; 
                const vz = (Math.random() - 0.5) * 0.6;
                
                scene.add(mesh);
                whaleParticles.push({
                    mesh: mesh, vx: vx, vy: vy, vz: vz,
                    life: 1.0, decay: 0.015 + Math.random() * 0.01 
                });
            }
        }

        function spawnRipple(originPos) {
            const mat = new THREE.ShaderMaterial({
                uniforms: {
                    progress: { value: 0.0 },
                    color: { value: new THREE.Color(0xffffff) } 
                },
                vertexShader: `
                    varying vec2 vUv;
                    void main() {
                        vUv = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                `,
                fragmentShader: `
                    uniform float progress;
                    uniform vec3 color;
                    varying vec2 vUv;
                    void main() {
                        vec2 uv = vUv - 0.5;
                        float dist = length(uv) * 2.0; 
                        
                        float ring = 1.0 - smoothstep(0.0, 0.08, abs(dist - progress));
                        float alpha = ring * pow(1.0 - progress, 1.5) * smoothstep(1.0, 0.8, dist);
                        
                        gl_FragColor = vec4(color, alpha * 0.5);
                    }
                `,
                transparent: true,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                side: THREE.DoubleSide
            });

            const geo = new THREE.PlaneGeometry(18, 18); 
            const mesh = new THREE.Mesh(geo, mat);
            mesh.rotation.x = -Math.PI / 2; 
            const waveTime = water && water.userData && water.userData.waveTimeUniform
                ? water.userData.waveTimeUniform.value : 0;
            const worldX = originPos.x;
            const worldZ = originPos.z;
            mesh.position.set(
                worldX,
                getRenderedOceanWaveHeight(worldX, worldZ, waveTime) + 0.035,
                worldZ
            );
            const slopeStep = 3;
            const slopeX = (getRenderedOceanWaveHeight(worldX + slopeStep, worldZ, waveTime)
                - getRenderedOceanWaveHeight(worldX - slopeStep, worldZ, waveTime)) / (2 * slopeStep);
            const slopeZ = (getRenderedOceanWaveHeight(worldX, worldZ + slopeStep, waveTime)
                - getRenderedOceanWaveHeight(worldX, worldZ - slopeStep, waveTime)) / (2 * slopeStep);
            mesh.rotation.x = -Math.PI / 2 + Math.atan(slopeZ) * 0.55;
            mesh.rotation.z = -Math.atan(slopeX) * 0.55;
            scene.add(mesh);

            ripples.push({
                mesh: mesh,
                worldX: worldX,
                worldZ: worldZ,
                life: 0.0,
                speed: 0.003 + Math.random() * 0.002
            });
        }

        function spawnLanternParticles(originPos) {
            const count = 5 + Math.floor(Math.random() * 4); 
            for (let i = 0; i < count; i++) {
                const mat = new THREE.ShaderMaterial({
                    uniforms: { opacity: { value: 1.0 } },
                    vertexShader: `
                        varying vec3 vNormal;
                        varying vec3 vViewPosition;
                        void main() {
                            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                            vViewPosition = -mvPosition.xyz;
                            vNormal = normalize(normalMatrix * normal);
                            gl_Position = projectionMatrix * mvPosition;
                        }
                    `,
                    fragmentShader: `
                        uniform float opacity;
                        varying vec3 vNormal;
                        varying vec3 vViewPosition;
                        void main() {
                            vec3 normal = normalize(vNormal);
                            vec3 viewDir = normalize(vViewPosition);
                            float intensity = max(dot(normal, viewDir), 0.0);
                            intensity = pow(intensity, 2.5);
                            vec3 color = vec3(1.0, 0.45, 0.05);
                            gl_FragColor = vec4(color, intensity * opacity);
                        }
                    `,
                    blending: THREE.NormalBlending,
                    transparent: true,
                    depthWrite: false,
                    side: THREE.FrontSide
                });
                
                const mesh = new THREE.Mesh(particleGeo, mat);
                mesh.position.copy(originPos);
                mesh.position.x += (Math.random() - 0.5) * 1.2;
                mesh.position.y += 0.8 + Math.random() * 0.5;
                mesh.position.z += (Math.random() - 0.5) * 1.2;
                
                const vx = (Math.random() - 0.5) * 0.015;
                const vy = 0.015 + Math.random() * 0.015; 
                const vz = (Math.random() - 0.5) * 0.015;
                
                scene.add(mesh);
                particles.push({
                    mesh: mesh, vx: vx, vy: vy, vz: vz,
                    life: 1.0, decay: 0.008 + Math.random() * 0.01, 
                    phase: Math.random() * Math.PI * 2 
                });
            }
        }

        function triggerShootingStar(now) {
            isShootingStarActive = true;
            shootingStarStartTime = now;
            lastShootingStarTime = now;

            const angle = Math.random() * Math.PI * 2;
            const radius = 1000 + Math.random() * 800;
            const height = 500 + Math.random() * 700;

            shootingStarStartPos.set(
                Math.cos(angle) * radius,
                height,
                Math.sin(angle) * radius - 300
            );

            const dirAngle = angle + Math.PI + (Math.random() - 0.5) * 0.8;
            const length = 500 + Math.random() * 400;
            shootingStarDir.set(
                Math.cos(dirAngle) * length,
                -200 - Math.random() * 250,
                Math.sin(dirAngle) * length
            );
        }

        function updateShootingStar(now) {
            if (!shootingStar) return;

            if (!isShootingStarActive) {
                const isDarkEnough = stars && stars.material.uniforms.globalOpacity.value > 0.2;
                if (isDarkEnough && (now - lastShootingStarTime > nextShootingStarInterval)) {
                    triggerShootingStar(now);
                    if (Math.random() < 0.25) {
                        nextShootingStarInterval = 800 + Math.random() * 2000; 
                    } else {
                        nextShootingStarInterval = 8000 + Math.random() * 30000;
                    }
                }
                return;
            }

            const elapsed = (now - shootingStarStartTime) * 0.001;
            const t = elapsed / SHOOTING_STAR_DURATION;

            if (t >= 1.0) {
                isShootingStarActive = false;
                shootingStar.material.opacity = 0;
                return;
            }

            const headT = t;
            const tailT = Math.max(0, t - 0.28);

            const headPos = shootingStarStartPos.clone().addScaledVector(shootingStarDir, headT);
            const tailPos = shootingStarStartPos.clone().addScaledVector(shootingStarDir, tailT);

            const positions = shootingStar.geometry.attributes.position.array;
            positions[0] = headPos.x;
            positions[1] = headPos.y;
            positions[2] = headPos.z;
            positions[3] = tailPos.x;
            positions[4] = tailPos.y;
            positions[5] = tailPos.z;

            shootingStar.geometry.attributes.position.needsUpdate = true;

            let opacity = 1.0;
            if (t < 0.15) {
                opacity = t / 0.15;
            } else if (t > 0.65) {
                opacity = (1.0 - t) / 0.35;
            }
            
            shootingStar.material.opacity = opacity;
        }

        function updateTimeOfDay(progress) {
            currentProgress = progress;
            
            const hourAngle = (progress - 0.5) * Math.PI * 2;
            const distance = 4000;
            
            const latitude = 35.0; 
            const maxAltitude = (90 - latitude) * Math.PI / 180; 

            sun.x = Math.sin(hourAngle) * distance; 
            sun.y = Math.cos(hourAngle) * Math.sin(maxAltitude) * distance; 
            sun.z = -Math.cos(hourAngle) * Math.cos(maxAltitude) * distance; 
            
            moon.x = Math.sin(hourAngle + Math.PI) * distance;
            moon.y = Math.cos(hourAngle + Math.PI) * Math.sin(maxAltitude) * distance;
            moon.z = -Math.cos(hourAngle + Math.PI) * Math.cos(maxAltitude) * distance;

            if (sunMesh) sunMesh.position.copy(sun).multiplyScalar(0.25);
            if (moonMesh) moonMesh.position.copy(moon).multiplyScalar(0.25);

            const elevationRatio = Math.cos(hourAngle);
            const sunElevation = elevationRatio * 90; 
            
            let dayRatio = THREE.MathUtils.clamp((sunElevation + 15) / 30, 0, 1);
            let nightRatio = 1.0 - dayRatio;
            currentNightRatio = nightRatio;
            
            // 朝焼け・夕焼けを広めの時間帯でゆっくり移行させる
            const dawnRatio = Math.exp(-Math.pow((progress - 0.25) / 0.135, 2) * 0.9);
            const duskRatio = Math.exp(-Math.pow((progress - 0.75) / 0.135, 2) * 0.9);
            let sunsetRatio = Math.max(dawnRatio, duskRatio);
            
            // 夕暮れ時に海鳥をフェードイン
            let isEvening = progress > 0.5 && progress < 0.85;
            if (isEvening && sunsetRatio > 0.05) {
                targetBirdOpacity = Math.min(sunsetRatio * 1.5, 0.85);
            } else {
                targetBirdOpacity = 0;
            }

            const skyUniforms = sky.material.uniforms;
            if (skyUniforms['sunPosition']) skyUniforms['sunPosition'].value.copy(sun);

            // 昼間も太陽高度に合わせて大気の青み・透明感を少しずつ変える
            if (skyUniforms['turbidity']) {
                skyUniforms['turbidity'].value = 6.2 + (1.0 - dayRatio) * 1.4 + sunsetRatio * 1.2;
            }
            if (skyUniforms['rayleigh']) {
                skyUniforms['rayleigh'].value = 2.35 + dayRatio * 0.85 + sunsetRatio * 0.55;
            }
            if (skyUniforms['mieCoefficient']) {
                skyUniforms['mieCoefficient'].value = 0.00035 + sunsetRatio * 0.00055;
            }
            if (skyUniforms['mieDirectionalG']) {
                skyUniforms['mieDirectionalG'].value = 0.76 + sunsetRatio * 0.06;
            }
            
            let sunMeshColor = new THREE.Color(4.0, 4.0, 4.0).lerp(new THREE.Color(1.0, 0.35, 0.0), sunsetRatio);
            sunMesh.material.color.copy(sunMeshColor);
            let sunOpacity = THREE.MathUtils.clamp((sunElevation + 5) / 10, 0, 1);
            sunOpacity *= (1.0 - Math.pow(sunsetRatio, 0.6)); 
            sunMesh.material.opacity = sunOpacity;
            
            if (underwaterRayMaterial) {
                // 昼は太陽光の淡い白青、夜は月光の銀青。夜間も消灯しない。
                const rayDayColor = new THREE.Color(0xd9f4ff);
                const rayNightColor = new THREE.Color(0x83b9e8);
                underwaterRayMaterial.uniforms.uColor.value.copy(
                    rayNightColor.lerp(rayDayColor, dayRatio * 0.72 + sunsetRatio * 0.12)
                );
                underwaterRayMaterial.uniforms.uStrength.value =
                    0.32 + dayRatio * 0.18 + sunsetRatio * 0.035 + nightRatio * 0.055;
                const lightSource = sunElevation > -5 ? sun : moon;
                underwaterRayLightDirection.set(
                    lightSource.x * 0.22,
                    Math.max(0.42, Math.abs(lightSource.y) * 0.34),
                    lightSource.z * 0.22
                ).normalize();
            }
            if (bioluminescence) bioluminescence.material.uniforms.globalOpacity.value = nightRatio * 0.8;
            if (stars) stars.material.uniforms.globalOpacity.value = nightRatio;
            if (moonMesh) moonMesh.material.opacity = nightRatio;

            if (sunElevation > -10) {
                directionalLight.position.copy(sun);
                const dawnColor = new THREE.Color(0xffc49a);
                const duskColor = new THREE.Color(0xff967f);
                const warmColor = new THREE.Color().lerpColors(dawnColor, duskColor, duskRatio);
                let dirColor = new THREE.Color(0xffffff).lerp(warmColor, sunsetRatio * 0.88);
                directionalLight.color.copy(dirColor);
                
                let lightInt = Math.max(0, (sunElevation + 10) / 20) * (2.0 - sunsetRatio * 1.5); 
                directionalLight.intensity = lightInt;
            } else {
                directionalLight.position.copy(moon);
                directionalLight.color.copy(MOONLIGHT_COLOR);
                directionalLight.intensity = nightRatio * 1.0; 
            }
            
            if (sunElevation > -2) {
                water.material.uniforms['sunDirection'].value.copy(sun).normalize();
                const warmReflection = new THREE.Color(0xfff2dc)
                    .lerp(new THREE.Color(0xffad82), sunsetRatio * 0.68)
                    .multiplyScalar(0.78 + dayRatio * 0.32);
                water.material.uniforms['sunColor'].value.copy(warmReflection);
            } else {
                // 夜は月の方向から淡い銀青色の反射を水面へ落とす
                water.material.uniforms['sunDirection'].value.copy(moon).normalize();
                const moonReflection = new THREE.Color(0xc9ddff).multiplyScalar(0.42 + nightRatio * 0.34);
                water.material.uniforms['sunColor'].value.copy(moonReflection);
            }

            const ambientDay = new THREE.Color(0x77aaff); 
            const ambientNight = new THREE.Color(0x344b62); 
            const ambientDawn = new THREE.Color(0x9a7180);
            const ambientDusk = new THREE.Color(0x9b6470);
            const ambientWarm = new THREE.Color().lerpColors(ambientDawn, ambientDusk, duskRatio);

            let clearAmbient = new THREE.Color().lerpColors(ambientNight, ambientDay, dayRatio).lerp(ambientWarm, sunsetRatio * 0.78);
            ambientLight.color.copy(clearAmbient);
            
            let baseAmbientInt = 0.35 + (dayRatio * 0.25) - (sunsetRatio * 0.3) + (nightRatio * 0.06);
            ambientLight.intensity = baseAmbientInt;

            let clearWater = new THREE.Color().lerpColors(WATER_BASE_NIGHT, WATER_BASE_DAY, dayRatio)
                .lerp(WATER_BASE_SUNSET, sunsetRatio * 0.82);
            water.material.uniforms['waterColor'].value.copy(clearWater);

            let baseExp = 0.5 + (dayRatio * 0.2) - (sunsetRatio * 0.25) + (nightRatio * 0.045); 
            renderer.toneMappingExposure = baseExp;

            scheduleEnvironmentMapUpdate();
            if (window.DrifanEnhancements) DrifanEnhancements.updateTime(progress, dayRatio, sunsetRatio, nightRatio);
        }

        function onWindowResize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }

        // 水面シェーダーと漂流物で共用する、同一形状の波高計算。
        // PlaneGeometryのローカルY軸はワールドZ軸と反転するため、ここでも符号を合わせる。
        function getOceanWaveHeight(worldX, worldZ, waveTime) {
            // Water mesh is rotated -90 degrees around X: local Y is world -Z,
            // while local Z displacement becomes world-space height.
            const localX = worldX;
            const localY = -worldZ;
            return Math.sin(localX * 0.0068 + localY * 0.0042 + waveTime * 0.72) * 0.72
                + Math.sin(localX * 0.0034 - localY * 0.0072 - waveTime * 0.52) * 0.42
                + Math.sin((localX - localY) * 0.0085 + waveTime * 0.88) * 0.18;
        }

        // 頂点変形された水面は頂点間を線形補間して描画される。
        // 漂流物も同じ補間面の高さを使い、解析式との差による浮き沈みを防ぐ。
        function getRenderedOceanWaveHeight(worldX, worldZ, waveTime) {
            const baseWaterLevel = water ? water.position.y : 0;
            if (!water || !water.geometry || !water.geometry.parameters) {
                return baseWaterLevel + getOceanWaveHeight(worldX, worldZ, waveTime);
            }
            const p = water.geometry.parameters;
            const width = p.width || 40000;
            const height = p.height || 40000;
            const nx = Math.max(1, p.widthSegments || 512);
            const ny = Math.max(1, p.heightSegments || 512);
            const sx = width / nx;
            const sy = height / ny;
            const localX = worldX - water.position.x;
            const localY = -(worldZ - water.position.z);
            const gx = THREE.MathUtils.clamp((localX + width * .5) / sx, 0, nx);
            const gy = THREE.MathUtils.clamp((localY + height * .5) / sy, 0, ny);
            const ix = Math.min(Math.floor(gx), nx - 1);
            const iy = Math.min(Math.floor(gy), ny - 1);
            const tx = gx - ix;
            const ty = gy - iy;
            const sample = (x, y) => {
                const vertexX = -width * .5 + x * sx;
                const vertexLocalY = -height * .5 + y * sy;
                return getOceanWaveHeight(vertexX + water.position.x, -(vertexLocalY) + water.position.z, waveTime);
            };
            // PlaneGeometry uses two triangles per cell (a-b-d / b-c-d), not a bilinear patch.
            // Interpolate on the same triangle selected by the rendered mesh diagonal.
            const a = sample(ix, iy);
            const b = sample(ix, iy + 1);
            const c = sample(ix + 1, iy + 1);
            const d = sample(ix + 1, iy);
            if (tx + ty <= 1) return baseWaterLevel + a * (1 - tx - ty) + b * ty + d * tx;
            return baseWaterLevel + b * (1 - tx) + c * (tx + ty - 1) + d * (1 - ty);
        }

        function getFloaterCollisionRadius(floater, dirX, dirZ) {
            const data = floater.userData || {};
            const fallback = data.collisionRadius || 1.5;
            const halfLength = data.collisionHalfLength || fallback;
            const halfWidth = data.collisionHalfWidth || fallback;
            const angle = floater.rotation.y || 0;
            const along = dirX * Math.cos(angle) - dirZ * Math.sin(angle);
            const across = dirX * Math.sin(angle) + dirZ * Math.cos(angle);
            const normalized = (along * along) / (halfLength * halfLength)
                + (across * across) / (halfWidth * halfWidth);
            return normalized > 0 ? 1 / Math.sqrt(normalized) : fallback;
        }

        let lastRenderTime = 0;
        let lastKnownWaterLevel = 0;
        let pmremRenderTarget = null;
        let pmremUpdateTimer = null;

        // 時間ダイヤル操作中の連続生成を避け、最後の空だけを反映する。
        // 古いテクスチャではなくRenderTarget全体を解放する。
        function scheduleEnvironmentMapUpdate() {
            if (!pmremGenerator || !sky || !scene) return;
            if (pmremUpdateTimer !== null) clearTimeout(pmremUpdateTimer);
            pmremUpdateTimer = setTimeout(() => {
                pmremUpdateTimer = null;
                if (!pmremGenerator || !sky || !scene || !renderer) return;
                try {
                    const nextTarget = pmremGenerator.fromScene(sky);
                    const previousTarget = pmremRenderTarget;
                    pmremRenderTarget = nextTarget;
                    scene.environment = nextTarget.texture;
                    if (previousTarget) previousTarget.dispose();
                } catch (error) {
                    console.warn('DrifanTheck: environment map refresh failed; keeping the previous map.', error);
                }
            }, 180);
        }

        function animate(now) {
            requestAnimationFrame(animate);
            render(now);
        }

        function render(now = performance.now()) {
            const deltaSeconds = lastRenderTime ? Math.min((now - lastRenderTime) / 1000, (window.DrifanConfig && DrifanConfig.limits.maxFrameDelta) || 0.05) : 1 / 60;
            lastRenderTime = now;
            const frameScale = deltaSeconds * 60;
            const time = now * 0.001;
            const nowMs = now;
            updateUnderwaterLightRays(time);
            if (typeof updateSeabedMotion === 'function') updateSeabedMotion(time);
            const currentWaterLevel = water ? water.position.y : 0;
            const waterLevelDelta = currentWaterLevel - lastKnownWaterLevel;
            lastKnownWaterLevel = currentWaterLevel;
            if (waterLevelDelta !== 0) {
                // 水位が動いたフレームでは、短時間だけ残る水面由来の粒子も同じ量だけ追従させる。
                particles.forEach(particle => { particle.mesh.position.y += waterLevelDelta; });
            }
            if (window.DrifanEnhancements) {
                DrifanEnhancements.updateFrame(nowMs, currentNightRatio, deltaSeconds);
                DrifanEnhancements.updateDiscoveryEffects(deltaSeconds, waterLevelDelta);
            }
            if (bioluminescence && bioluminescence.material.uniforms.waterLevel) {
                bioluminescence.material.uniforms.waterLevel.value = currentWaterLevel;
            }

            // レアな浮き玉の星形パーツを、控えめに明滅させる
            for (const floater of floaters) {
                if (!floater.userData || !floater.userData.isRareGlassBall) continue;
                floater.traverse((part) => {
                    if (part.name !== "starlit-sparkle") return;
                    const phase = (part.userData.sparklePhase || 0) + time * 2.0;
                    const twinkle = 0.5 + 0.5 * Math.sin(phase);
                    const scale = (part.userData.baseSparkleScale || 1) * (0.68 + twinkle * 0.58);
                    part.scale.setScalar(scale);
                    part.material.opacity = 0.28 + twinkle * 0.68;
                    part.rotation.x = time * 0.45 + phase * 0.2;
                    part.rotation.y = time * 0.7 + phase * 0.3;
                });
            }

            // 月と蛍火の特別な漂流物も、控えめな明滅で呼吸するように輝かせる
            for (const floater of floaters) {
                const data = floater.userData || {};
                if (!(data.isRareLantern || data.isRareRecord || data.isRareBoat)) continue;
                floater.traverse((part) => {
                    const animated = part.name === "firefly-mote" || part.name === "moon-glint-sparkle" || part.name === "sail-constellation" || part.name === "sail-constellation-front" || part.name === "sail-constellation-back";
                    if (!animated) return;
                    const phase = (part.userData.sparklePhase || 0) + time * (part.name === "firefly-mote" ? 1.25 : 1.7);
                    const glow = 0.5 + 0.5 * Math.sin(phase);
                    if (part.material && "opacity" in part.material) part.material.opacity = 0.22 + glow * 0.68;
                    const base = part.userData.baseSparkleScale || 1;
                    part.scale.setScalar(base * (0.78 + glow * 0.42));
                    part.rotation.y = time * 0.45 + phase * 0.18;
                });
            }

            water.material.uniforms['time'].value += 0.2 * deltaSeconds;
            if (water.userData.waveTimeUniform) {
                water.userData.waveTimeUniform.value += 0.75 * deltaSeconds;
            } 
            
            if (bioluminescence) {
                bioluminescence.material.uniforms['time'].value = time;
            }

            if (stars) {
                stars.material.uniforms['time'].value = time;
                stars.rotation.y = time * 0.004;
            }

            for (let i = ripples.length - 1; i >= 0; i--) {
                let r = ripples[i];
                r.life += r.speed * frameScale;
                if (r.life >= 1.0) {
                    if (window.DrifanObjects) DrifanObjects.removeSceneObject(scene, r.mesh, { dispose: true });
                    else {
                        scene.remove(r.mesh);
                        if (r.mesh.material) r.mesh.material.dispose();
                        if (r.mesh.geometry) r.mesh.geometry.dispose();
                    }
                    ripples.splice(i, 1);
                } else {
                    const waveTime = water && water.userData && water.userData.waveTimeUniform
                        ? water.userData.waveTimeUniform.value : time * 0.2;
                    const x = r.worldX !== undefined ? r.worldX : r.mesh.position.x;
                    const z = r.worldZ !== undefined ? r.worldZ : r.mesh.position.z;
                    r.mesh.position.y = getRenderedOceanWaveHeight(x, z, waveTime) + 0.035;
                    const step = 3;
                    const slopeX = (getRenderedOceanWaveHeight(x + step, z, waveTime)
                        - getRenderedOceanWaveHeight(x - step, z, waveTime)) / (2 * step);
                    const slopeZ = (getRenderedOceanWaveHeight(x, z + step, waveTime)
                        - getRenderedOceanWaveHeight(x, z - step, waveTime)) / (2 * step);
                    r.mesh.rotation.x = -Math.PI / 2 + Math.atan(slopeZ) * 0.55;
                    r.mesh.rotation.z = -Math.atan(slopeX) * 0.55;
                    r.mesh.material.uniforms.progress.value = r.life;
                }
            }

            // 海鳥の更新
            currentBirdOpacity += (targetBirdOpacity - currentBirdOpacity) * (1 - Math.pow(0.98, frameScale));
            if (birdsGroup) {
                if (currentBirdOpacity > 0.01) {
                    birdsGroup.visible = true;
                    birdsGroup.children[0].userData.mat.opacity = currentBirdOpacity;
                    
                    const nextWorldPos = new THREE.Vector3();
                    
                    birdsGroup.children.forEach(bird => {
                        const ud = bird.userData;
                        const wind = window.DrifanEnhancements ? DrifanEnhancements.getWind() : {x:0,z:0,strength:0};
                        // 風の向きを軌道の接線方向へ投影し、追い風・向かい風で飛行速度を微調整。
                        const tangentX = -Math.sin(ud.orbitPhase);
                        const tangentZ = Math.cos(ud.orbitPhase);
                        const windAlongPath = wind.x * tangentX + wind.z * tangentZ;
                        ud.orbitPhase -= (ud.orbitSpeed * 0.6 + windAlongPath * 0.35) * deltaSeconds;

                        bird.position.x = Math.cos(ud.orbitPhase) * ud.orbitRadius;
                        bird.position.z = Math.sin(ud.orbitPhase) * ud.orbitRadius;
                        bird.position.y = ud.baseY + Math.sin(time * 0.5 + ud.phase) * 15;
                        
                        // 進行方向を向く
                        const nextX = Math.cos(ud.orbitPhase - 0.1) * ud.orbitRadius;
                        const nextZ = Math.sin(ud.orbitPhase - 0.1) * ud.orbitRadius;
                        nextWorldPos.set(nextX, bird.position.y, nextZ);
                        birdsGroup.localToWorld(nextWorldPos);
                        bird.lookAt(nextWorldPos);
                        
                        // 羽ばたき (時々滑空)
                        const flapAmount = Math.sin(time * ud.flapSpeed + ud.phase);
                        const glide = Math.sin(time * 0.4 + ud.phase) > 0.3 ? 0.1 : 1.0; 
                        const angle = flapAmount * 0.5 * glide + 0.2;
                        
                        ud.rightWing.rotation.z = angle;
                        ud.leftWing.rotation.z = -angle;
                        
                        // 滑空時は少し体を傾ける
                        bird.rotation.z = Math.sin(time * 0.2 + ud.phase) * 0.3 * (1.0 - glide);
                    });
                } else {
                    birdsGroup.visible = false;
                }
            }

            if (rock) {
                 rock.position.y = 1.3 + Math.sin(time * 0.5) * 0.04;
                 rock.rotation.y = 0.75 + Math.sin(time * 0.1) * 0.01;
            }

            const rockX = rock ? rock.position.x : 0;
            const rockZ = rock ? rock.position.z : 0;
            const avoidRadius = 12.0; 

            floaters.forEach(f => {
                // 前フレームの追加波揺れを先に戻し、基礎の浮遊運動を毎フレーム安定して計算
                if (f.userData.waveLastOffset) {
                    f.position.y -= f.userData.waveLastOffset;
                    f.userData.waveLastOffset = 0;
                }
                let forceX = 0, forceZ = 0;
                
                if (!f.userData.isBottle || !f.userData.isSinking) {
                    if (rock) {
                        const dx = f.position.x - rockX;
                        const dz = f.position.z - rockZ;
                        const distSq = dx * dx + dz * dz;

                        if (distSq < avoidRadius * avoidRadius && distSq > 0.001) {
                            const dist = Math.sqrt(distSq);
                            const pushFactor = Math.pow(1.0 - (dist / avoidRadius), 2.0) * 0.15;
                            forceX = (dx / dist) * pushFactor;
                            forceZ = (dz / dist) * pushFactor;
                            f.userData.rotSpeed += (Math.random() - 0.5) * 0.001 * frameScale;
                        }
                    }

                    f.userData.rotSpeed += (f.userData.baseRotSpeed - f.userData.rotSpeed) * (1 - Math.pow(0.95, frameScale));

                    const wind = window.DrifanEnhancements ? DrifanEnhancements.getWind() : {x:0,z:0,strength:0};
                    const windFactor = f.userData.isBottle && f.userData.isSinking ? 0.12 : (f.userData.isBoat ? 0.72 : 0.42);
                    const targetVx = f.userData.baseSpeedX + forceX + wind.x * windFactor;
                    const targetVz = f.userData.baseSpeedZ + forceZ + wind.z * windFactor;
                    f.userData.vx += (targetVx - f.userData.vx) * (1 - Math.pow(0.94, frameScale));
                    f.userData.vz += (targetVz - f.userData.vz) * (1 - Math.pow(0.94, frameScale));
                    f.position.x += f.userData.vx * frameScale;
                    f.position.z += f.userData.vz * frameScale;
                    
                    if (f.position.x < -150) { 
                        f.userData.encounterId = null;
                        f.position.x = 150; 
                        f.position.z = (Math.random() - 0.5) * 200 - 20; 
                        f.userData.vx = f.userData.baseSpeedX;
                        f.userData.vz = f.userData.baseSpeedZ;
                        f.userData.rotSpeed = f.userData.baseRotSpeed;
                    }
                    if (f.position.z > 80) { 
                        f.userData.encounterId = null;
                        f.position.z = -120; 
                        f.position.x = (Math.random() - 0.5) * 300; 
                        f.userData.vx = f.userData.baseSpeedX;
                        f.userData.vz = f.userData.baseSpeedZ;
                        f.userData.rotSpeed = f.userData.baseRotSpeed;
                    }
                }

                if (f.userData.isBottle) {
                    if (f.userData.isSinking) {
                        // 砂地メッシュと同一の変位式。PlaneGeometry のローカルYはワールド-Z。
                        const getSandHeightAt = (worldX, worldZ) => {
                            const x = worldX;
                            const z = -worldZ;
                            const broadRise =
                                Math.sin(x * 0.012 + Math.sin(z * 0.009) * 0.7) * 0.48 +
                                Math.sin(z * 0.016 - x * 0.006) * 0.32 +
                                Math.sin((x + z) * 0.008) * 0.20;
                            const fineUndulation =
                                Math.sin(x * 0.13 + Math.sin(z * 0.11) * 0.55) * 0.55 +
                                Math.sin(z * 0.16 - x * 0.075) * 0.30 +
                                Math.sin((x - z) * 0.21) * 0.15;
                            const microTexture =
                                Math.sin(x * 0.34 + Math.sin(z * 0.27) * 0.6) * 0.55 +
                                Math.sin(z * 0.41 - x * 0.19) * 0.30 +
                                Math.sin((x + z) * 0.53) * 0.15;
                            return -3.68 + broadRise * 0.22 + fineUndulation * 0.025 + microTexture * 0.006;
                        };

                        if (!f.userData.hasTouchedSeabed) {
                            f.position.y -= 0.015 * frameScale;

                            // ボトルモデルの長軸は生成時点でローカル +X（LatheGeometry を -90°回転）。
                            // 原点は瓶の底側端。全長を砂面に沿って走査して接地位置を求める。
                            const bottleLength = 4.13;
                            const bottleRadius = 0.525;
                            const yaw = f.rotation.y;
                            const axisX = Math.cos(yaw);
                            const axisZ = -Math.sin(yaw);
                            const samples = 17;
                            const groundSamples = [];
                            for (let sample = 0; sample < samples; sample++) {
                                const t = sample / (samples - 1);
                                groundSamples.push(getSandHeightAt(
                                    f.position.x + axisX * bottleLength * t,
                                    f.position.z + axisZ * bottleLength * t
                                ));
                            }
                            const startHeight = groundSamples[0];
                            const endHeight = groundSamples[groundSamples.length - 1];
                            let requiredLift = 0;
                            for (let sample = 0; sample < samples; sample++) {
                                const t = sample / (samples - 1);
                                const expectedCenterlineY = startHeight + (endHeight - startHeight) * t;
                                requiredLift = Math.max(requiredLift, groundSamples[sample] - expectedCenterlineY);
                            }

                            // ローカル +X を、砂面の傾斜を含む実際の接地方向へ向ける。
                            // Euler の rotation.z で無理に倒す旧方式をやめ、Quaternion で姿勢を直接指定。
                            const targetDirection = new THREE.Vector3(
                                axisX * bottleLength,
                                endHeight - startHeight,
                                axisZ * bottleLength
                            ).normalize();
                            const targetQuaternion = new THREE.Quaternion().setFromUnitVectors(
                                new THREE.Vector3(1, 0, 0),
                                targetDirection
                            );
                            const targetY = startHeight + requiredLift + bottleRadius - 0.012;

                            if (f.position.y <= targetY + 0.10) {
                                f.position.y = targetY;
                                if (!f.userData.settlingStartedAt) {
                                    f.userData.settlingStartedAt = nowMs;
                                    f.userData.seabedTargetQuaternion = targetQuaternion.clone();
                                }
                                // 0.65秒以上かけて、瓶の長軸を砂面に沿う横向きへ確実に倒す。
                                f.quaternion.slerp(f.userData.seabedTargetQuaternion, 0.24);
                                const settledAngle = f.quaternion.angleTo(f.userData.seabedTargetQuaternion);
                                if (nowMs - f.userData.settlingStartedAt >= 650 && settledAngle < 0.025) {
                                    f.quaternion.copy(f.userData.seabedTargetQuaternion);
                                    f.userData.hasTouchedSeabed = true;
                                    f.userData.seabedTouchTime = nowMs;
                                    f.userData.settledQuaternion = f.quaternion.clone();
                                    f.userData.vx = 0;
                                    f.userData.vz = 0;
                                }
                            }
                        } else if (nowMs - (f.userData.seabedTouchTime || nowMs) >= 2800) {
                            // 横倒しの状態を見せた後、新しい漂流瓶として再配置。
                            f.userData.isSinking = false;
                            f.userData.hasTouchedSeabed = false;
                            f.userData.seabedTouchTime = 0;
                            f.userData.settlingStartedAt = 0;
                            f.userData.seabedTargetQuaternion = null;
                            f.userData.settledQuaternion = null;
                            f.position.x = (Math.random() - 0.5) * 300;
                            f.position.z = (Math.random() - 0.5) * 200 - 20;
                            f.position.y = -0.05;

                            f.rotation.set(0, 0, 0);
                            f.userData.vx = f.userData.baseSpeedX;
                            f.userData.vz = f.userData.baseSpeedZ;

                            f.userData.message = PRESET_MESSAGES[Math.floor(Math.random() * PRESET_MESSAGES.length)];
                            f.userData.encounterId = null;

                            const cork = f.getObjectByName("cork");
                            const letter = f.getObjectByName("letter");
                            const string = f.getObjectByName("string");
                            if (cork) cork.visible = true;
                            if (letter) letter.visible = true;
                            if (string) string.visible = true;
                        } else {
                            if (f.userData.settledQuaternion) {
                                f.quaternion.copy(f.userData.settledQuaternion);
                            }
                        }
                    } else {
                        f.position.y = -0.05 + Math.sin(time * 1.6 + f.userData.phase) * f.userData.bobHeight + Math.sin(f.position.x*.035+f.position.z*.022+time*.72)*.018;
                        f.rotation.x = Math.sin(time * 1.4 + f.userData.phase) * 0.12;
                        f.rotation.z = Math.cos(time * 1.8 + f.userData.phase) * 0.08;
                        f.rotation.y += f.userData.rotSpeed * frameScale;
                    }
                } else if (f.userData.isLantern) {
                    let glowScale = 1.0;
                    const nightLightFactor = f.userData.isNightExtra
                        ? THREE.MathUtils.smoothstep(currentNightRatio, 0.25, 0.75)
                        : 1.0;
                    let lightIntensity = 0.5 * nightLightFactor;
                    
                    if (f.userData.isGlowing) {
                        const elapsed = nowMs - f.userData.glowStartTime;
                        const duration = 4000; 
                        
                        if (elapsed < duration) {
                            const intensityPhase = Math.sin((elapsed / duration) * Math.PI);
                            glowScale = 1.0 + intensityPhase * 1.5; 
                            lightIntensity = 0.5 + intensityPhase * 3.0; 
                        } else {
                            f.userData.isGlowing = false;
                        }
                    }
                    
                    const pLight = f.getObjectByName("pLight");
                    const glow = f.getObjectByName("glow");
                    if (pLight) pLight.intensity = lightIntensity;
                    if (glow) {
                        glow.scale.set(glowScale, glowScale, glowScale);
                        if (f.userData.isNightExtra && glow.material.uniforms && glow.material.uniforms.glowOpacity) {
                            glow.material.uniforms.glowOpacity.value = nightLightFactor;
                        }
                    }

                    f.position.y = Math.sin(time * 1.8 + f.userData.phase) * f.userData.bobHeight + Math.sin(f.position.x*.035+f.position.z*.022+time*.72)*.018;
                    f.rotation.x = Math.sin(time * 1.2 + f.userData.phase) * 0.08; 
                    f.rotation.z = Math.cos(time * 1.5 + f.userData.phase) * 0.06; 
                    f.rotation.y += f.userData.rotSpeed * frameScale;
                } else if (f.userData.isBoat) {
                    f.position.y = Math.sin(time * 1.5 + f.userData.phase) * f.userData.bobHeight + Math.sin(f.position.x*.035+f.position.z*.022+time*.72)*.022;
                    f.rotation.x = Math.sin(time * 1.1 + f.userData.phase) * 0.055;
                    f.rotation.z = Math.cos(time * 1.3 + f.userData.phase) * 0.045;
                    f.rotation.y += f.userData.rotSpeed * frameScale;
                    // 帆はマストの根元を支点に、風向きと強さに合わせてごく小さくたわむ。
                    const sailWind = window.DrifanEnhancements ? DrifanEnhancements.getWind() : {x:0,z:0,strength:0};
                    const localWind = sailWind.x * Math.cos(f.rotation.y) - sailWind.z * Math.sin(f.rotation.y);
                    f.traverse(part => {
                        if (part.name !== 'main-sail' && part.name !== 'small-sail') return;
                        const phase = part.userData.sailPhase || 0;
                        const sizeFactor = part.name === 'small-sail' ? 0.62 : 1;
                        const flutter = Math.sin(time * (1.5 + sailWind.strength * 18) + phase) * (0.006 + sailWind.strength * 0.24);
                        const windBend = THREE.MathUtils.clamp(localWind * 1.35, -0.045, 0.045);
                        part.rotation.z = (windBend + flutter) * sizeFactor;
                    });
                } else {
                    let pushOffset = 0;
                    if (f.userData.isPushed) {
                        const elapsed = nowMs - f.userData.pushStartTime;
                        if (elapsed < 800) {
                            pushOffset = -Math.sin((elapsed / 800) * Math.PI) * 0.25;
                        } else {
                            f.userData.isPushed = false;
                        }
                    }

                    f.position.y = Math.sin(time * 1.8 + f.userData.phase) * f.userData.bobHeight + pushOffset;
                    f.rotation.x = Math.sin(time * 1.2 + f.userData.phase) * 0.08;
                    f.rotation.z = Math.cos(time * 1.5 + f.userData.phase) * 0.06;
                    f.rotation.y += f.userData.rotSpeed * frameScale;
                }

                // それぞれ異なる位相・周期の小さなうねりを重ね、波面に沿う自然な傾きを作る
                if (!(f.userData.isBottle && f.userData.isSinking)) {
                    const wavePhase = time * (f.userData.waveSpeed || 0.8)
                        + (f.userData.wavePhase || 0)
                        + f.position.x * 0.018 + f.position.z * 0.014;
                    const crossPhase = time * 0.61 + (f.userData.wavePhase || 0)
                        + f.position.x * 0.011 - f.position.z * 0.016;
                    const gentleBob = Math.sin(wavePhase) * (f.userData.waveAmplitude || 0.012)
                        + Math.sin(crossPhase) * (f.userData.waveAmplitude || 0.012) * 0.32;
                    const waveTime = water && water.userData.waveTimeUniform
                        ? water.userData.waveTimeUniform.value : time * 0.2;
                    const waveOffset = getRenderedOceanWaveHeight(f.position.x, f.position.z, waveTime) + gentleBob;
                    f.position.y += waveOffset;
                    f.userData.waveLastOffset = waveOffset;
                    const baseTiltX = f.rotation.x;
                    const baseTiltZ = f.rotation.z;
                    const slopeStep = 5.0;
                    const slopeX = (getRenderedOceanWaveHeight(f.position.x + slopeStep, f.position.z, waveTime)
                        - getRenderedOceanWaveHeight(f.position.x - slopeStep, f.position.z, waveTime)) / (2 * slopeStep);
                    const slopeZ = (getRenderedOceanWaveHeight(f.position.x, f.position.z + slopeStep, waveTime)
                        - getRenderedOceanWaveHeight(f.position.x, f.position.z - slopeStep, waveTime)) / (2 * slopeStep);
                    f.rotation.x = baseTiltX + Math.cos(crossPhase) * (f.userData.waveTilt || 0.01) + Math.atan(slopeZ) * 0.42;
                    f.rotation.z = baseTiltZ + Math.sin(wavePhase) * (f.userData.waveTilt || 0.01) * 0.72 - Math.atan(slopeX) * 0.42;
                }
            });

            // 漂流物同士の重なりを防ぐ。衝突時は押し分け、進行方向も少しだけ補正する
            // 3回の解決パスで密集時の押し戻し不足を減らす
            for (let pass = 0; pass < 3; pass++) {
                for (let i = 0; i < floaters.length; i++) {
                    const a = floaters[i];
                    if (a.userData.isBottle && a.userData.isSinking) continue;
                    for (let j = i + 1; j < floaters.length; j++) {
                        const b = floaters[j];
                        if (b.userData.isBottle && b.userData.isSinking) continue;
                        const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
                        const distSq = dx * dx + dz * dz;
                        const dist = Math.sqrt(Math.max(distSq, 0.0001));
                        // 同位置に重なった場合も、毎フレーム方向が反転しない決定的な法線を使う。
                        const fallbackAngle = (i * 17 + j * 31) * 2.399963229728653;
                        const nx = distSq < 0.0001 ? Math.cos(fallbackAngle) : dx / dist;
                        const nz = distSq < 0.0001 ? Math.sin(fallbackAngle) : dz / dist;
                        // 各物体の長軸・短軸と現在の向きに沿った接触半径を使う。
                        const minDist = getFloaterCollisionRadius(a, nx, nz)
                            + getFloaterCollisionRadius(b, -nx, -nz);
                        if (distSq >= minDist * minDist) continue;
                        const overlap = minDist - dist;
                        const massA = a.userData.collisionMass || (a.userData.isBoat ? 2.2 : a.userData.isDriftwood ? 1.8 : 1);
                        const massB = b.userData.collisionMass || (b.userData.isBoat ? 2.2 : b.userData.isDriftwood ? 1.8 : 1);
                        const invA = 1 / massA, invB = 1 / massB, invTotal = invA + invB;
                        const correction = overlap * 0.62;
                        const pushA = correction * invA / invTotal, pushB = correction * invB / invTotal;
                        a.position.x -= nx * pushA; a.position.z -= nz * pushA;
                        b.position.x += nx * pushB; b.position.z += nz * pushB;
                        if (pass === 0) {
                            const relativeX = b.userData.vx - a.userData.vx;
                            const relativeZ = b.userData.vz - a.userData.vz;
                            const relativeSpeed = relativeX * nx + relativeZ * nz;
                            if (relativeSpeed < 0) {
                                const impulse = -relativeSpeed * 0.28 / invTotal;
                                a.userData.vx -= nx * impulse * invA;
                                a.userData.vz -= nz * impulse * invA;
                                b.userData.vx += nx * impulse * invB;
                                b.userData.vz += nz * impulse * invB;
                                // 接触のかすかな接線成分だけを回転に移し、跳ね返りを穏やかにする。
                                const tangentSpeed = relativeX * nz - relativeZ * nx;
                                const spin = THREE.MathUtils.clamp(tangentSpeed * 0.012, -0.0012, 0.0012);
                                a.userData.rotSpeed = THREE.MathUtils.clamp(a.userData.rotSpeed - spin * invA, -0.012, 0.012);
                                b.userData.rotSpeed = THREE.MathUtils.clamp(b.userData.rotSpeed + spin * invB, -0.012, 0.012);
                            }
                        }
                    }
                }
            }

            updateShootingStar(nowMs);
            updateWhale(nowMs); 

            for (let i = particles.length - 1; i >= 0; i--) {
                let p = particles[i];
                p.life -= p.decay * frameScale;
                if (p.life <= 0) {
                    scene.remove(p.mesh);
                    p.mesh.material.dispose();
                    particles.splice(i, 1);
                } else {
                    p.mesh.position.x += (p.vx + Math.sin(time * 2.0 + p.phase) * 0.006) * frameScale;
                    p.mesh.position.y += p.vy * frameScale;
                    p.mesh.position.z += (p.vz + Math.cos(time * 1.5 + p.phase) * 0.006) * frameScale;
                    
                    if (p.mesh.material.uniforms) {
                        p.mesh.material.uniforms.opacity.value = p.life;
                    } else {
                        p.mesh.material.opacity = p.life;
                    }
                    const scale = p.life * 0.8;
                    p.mesh.scale.set(scale, scale, scale);
                }
            }

            for (let i = whaleParticles.length - 1; i >= 0; i--) {
                let p = whaleParticles[i];
                p.life -= p.decay * frameScale;
                p.vy -= 0.03 * frameScale; 
                if (p.life <= 0) {
                    scene.remove(p.mesh);
                    p.mesh.material.dispose();
                    whaleParticles.splice(i, 1);
                } else {
                    p.mesh.position.x += p.vx * frameScale;
                    p.mesh.position.y += p.vy;
                    p.mesh.position.z += p.vz * frameScale;
                    p.mesh.material.opacity = p.life * 0.6;
                    const scale = p.life * 2.5;
                    p.mesh.scale.set(scale, scale, scale);
                }
            }

            if (SEABED_VIEW_REVEAL) {
                const revealTarget = isSeabedViewActive ? 1 : 0;
                SEABED_VIEW_REVEAL.value += (revealTarget - SEABED_VIEW_REVEAL.value)
                    * (1 - Math.pow(0.0015, deltaSeconds));
                // 完全に海面へ戻ってから通常の不透明描画へ切り替え、復帰時の急な見た目の変化を防ぐ。
                if (!isSeabedViewActive && SEABED_VIEW_REVEAL.value < 0.005 && water.material.transparent) {
                    water.material.transparent = false;
                    water.material.depthWrite = true;
                    water.material.needsUpdate = true;
                }
            }
            // 海面と海底の間を滑らかに移動。完了後はOrbitControlsで自由に観察できる。
            if (seabedCameraTransition) {
                const transition = seabedCameraTransition;
                transition.elapsed = Math.min(transition.duration, transition.elapsed + deltaSeconds);
                const linear = transition.elapsed / transition.duration;
                const eased = linear * linear * (3 - 2 * linear);
                camera.position.lerpVectors(transition.startPosition, transition.endPosition, eased);
                controls.target.lerpVectors(transition.startTarget, transition.endTarget, eased);
                camera.lookAt(controls.target);
                if (linear >= 1) {
                    camera.position.copy(transition.endPosition);
                    controls.target.copy(transition.endTarget);
                    seabedCameraTransition = null;
                    if (transition.returning) {
                        if (surfaceControlLimits) {
                            controls.minDistance = surfaceControlLimits.minDistance;
                            controls.maxDistance = surfaceControlLimits.maxDistance;
                            controls.maxPolarAngle = surfaceControlLimits.maxPolarAngle;
                        }
                        savedSurfaceCamera = null;
                        surfaceControlLimits = null;
                        controls.enabled = true;
                    } else {
                        controls.enabled = true;
                    }
                    controls.update();
                }
            } else {
                controls.update();
            }
            renderer.render(scene, camera);

            // Lightweight runtime telemetry: rolling FPS plus Three.js draw/memory counters.
            // GPU execution time is not exposed here; these are CPU frame-rate and renderer counters.
            if (!window.DrifanPerformance) {
                window.DrifanPerformance = (() => {
                    let sampleStart = performance.now();
                    let sampleFrames = 0;
                    let debugPanel = null;
                    let snapshot = { fps: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0 };
                    if (new URLSearchParams(window.location.search).get('debug') === '1') {
                        debugPanel = document.createElement('div');
                        debugPanel.id = 'drifan-performance-overlay';
                        Object.assign(debugPanel.style, {
                            position: 'fixed', top: '8px', left: '8px', zIndex: '100000',
                            padding: '8px 10px', borderRadius: '7px',
                            background: 'rgba(0,0,0,0.78)', color: '#fff',
                            font: '11px/1.45 monospace', whiteSpace: 'pre',
                            pointerEvents: 'none', textShadow: '0 1px 2px #000'
                        });
                        debugPanel.textContent = 'DrifanTheck performance monitor\\nMeasuring…';
                        document.body.appendChild(debugPanel);
                    }
                    return {
                        update: (stamp, activeRenderer, activeScene) => {
                            sampleFrames++;
                            snapshot.drawCalls = activeRenderer.info.render.calls;
                            snapshot.triangles = activeRenderer.info.render.triangles;
                            snapshot.geometries = activeRenderer.info.memory.geometries;
                            snapshot.textures = activeRenderer.info.memory.textures;
                            if (stamp - sampleStart >= 1000) {
                                snapshot.fps = Math.round(sampleFrames * 1000 / (stamp - sampleStart));
                                sampleFrames = 0;
                                sampleStart = stamp;
                                let animatedBatches = 0, staticBatches = 0, animatedInstances = 0, staticInstances = 0;
                                activeScene.traverse((object) => {
                                    if (!object.userData) return;
                                    if (object.userData.seaweedInstanced) {
                                        animatedBatches++;
                                        animatedInstances += object.userData.instanceCount || 0;
                                    } else if (object.userData.seaweedStaticInstanced) {
                                        staticBatches++;
                                        staticInstances += object.userData.instanceCount || 0;
                                    }
                                });
                                snapshot.seaweed = { animatedBatches, animatedInstances, staticBatches, staticInstances };
                                snapshot.webgl2 = !!activeRenderer.capabilities.isWebGL2;
                                snapshot.maxTextureSize = activeRenderer.capabilities.maxTextureSize;
                                if (debugPanel) {
                                    const fallbackCount = (() => {
                                        let count = 0;
                                        activeScene.traverse((object) => {
                                            if (object.userData && object.userData.seaweedShaderFallbackApplied) count++;
                                        });
                                        return count;
                                    })();
                                    debugPanel.textContent = [
                                        'DrifanTheck performance',
                                        'FPS: ' + snapshot.fps,
                                        'Draw calls: ' + snapshot.drawCalls,
                                        'Triangles: ' + snapshot.triangles,
                                        'Geometries: ' + snapshot.geometries,
                                        'Textures: ' + snapshot.textures,
                                        'Seaweed animated: ' + animatedInstances + ' / ' + animatedBatches + ' batches',
                                        'Seaweed static: ' + staticInstances + ' / ' + staticBatches + ' batches',
                                        'WebGL2: ' + snapshot.webgl2,
                                        'Shader fallback: ' + fallbackCount
                                    ].join('\\n');
                                }
                            }
                        },
                        getSnapshot: () => JSON.parse(JSON.stringify(snapshot))
                    };
                })();
            }
            window.DrifanPerformance.update(now, renderer, scene);
        }
