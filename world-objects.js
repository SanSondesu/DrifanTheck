/* world-objects.js: feature functions using shared app.js state. */

        // 海面の下に広がる、静かな浅瀬の砂地。
        // 通常時は水面に隠れ、将来の「のぞく」機能で見せられるよう独立したMeshにする。
        function createSeabed() {
            seabedAnimatedObjects = [];
            // 動く生き物が岩・石を避けるための静的障害物インデックス。
            // 8-unit spatial cells avoid testing all 1,200 pebbles every frame.
            window.DrifanSeabedPhysics = {
                cellSize: 8,
                staticGrid: new Map(),
                rock: null,
                obstacleCount: 0
            };
            // 広い砂底を一枚の連続した面として見せる、低コントラストの滑らかな砂模様。
            // タイル反復や粒状ノイズを避け、周期が一致する緩やかな濃淡だけを重ねる。
            const canvas = document.createElement('canvas');
            canvas.width = 1024;
            canvas.height = 768;
            const ctx = canvas.getContext('2d');
            const image = ctx.createImageData(canvas.width, canvas.height);

            for (let y = 0; y < canvas.height; y++) {
                for (let x = 0; x < canvas.width; x++) {
                    const u = x / canvas.width;
                    const v = y / canvas.height;
                    const broad = Math.sin(u * Math.PI * 2 * 2 + Math.sin(v * Math.PI * 2 * 2) * 0.28)
                        * 0.48
                        + Math.sin(v * Math.PI * 2 * 3 - u * Math.PI * 2 * 2) * 0.30
                        + Math.sin((u + v) * Math.PI * 2 * 5) * 0.12
                        + Math.sin((u * 3 - v * 2) * Math.PI * 2) * 0.10;
                    const shade = broad * 2.2;
                    const i = (y * canvas.width + x) * 4;
                    image.data[i] = Math.max(0, Math.min(255, 193 + shade));
                    image.data[i + 1] = Math.max(0, Math.min(255, 177 + shade));
                    image.data[i + 2] = Math.max(0, Math.min(255, 153 + shade));
                    image.data[i + 3] = 255;
                }
            }
            ctx.putImageData(image, 0, 0);

            const sandTexture = new THREE.CanvasTexture(canvas);
            sandTexture.wrapS = THREE.ClampToEdgeWrapping;
            sandTexture.wrapT = THREE.ClampToEdgeWrapping;
            // Texture spans the entire floor once: no visible repeating square patches.
            sandTexture.repeat.set(1, 1);
            sandTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            sandTexture.encoding = THREE.sRGBEncoding;
            sandTexture.generateMipmaps = true;
            sandTexture.minFilter = THREE.LinearMipmapLinearFilter;
            sandTexture.magFilter = THREE.LinearFilter;

            // のぞく視点から遠景で砂地の端が見えにくいよう、床面を1.5倍に拡張。
            // 分割数は維持し、広い砂丘状の起伏に中規模のうねりを追加し、高低差を大きく強調する。
            // 中心位置・基準高さ・起伏の波長・海底オブジェクトの配置範囲は維持する。
            const sandGeometry = new THREE.PlaneGeometry(2400, 1800, 400, 300);
            const sandPositions = sandGeometry.attributes.position;
            for (let i = 0; i < sandPositions.count; i++) {
                const x = sandPositions.getX(i);
                const z = sandPositions.getY(i);
                const broadRise =
                    Math.sin(x * 0.012 + Math.sin(z * 0.009) * 0.7) * 0.48 +
                    Math.sin(z * 0.016 - x * 0.006) * 0.32 +
                    Math.sin((x + z) * 0.008) * 0.20 +
                    Math.sin(x * 0.026 + Math.sin(z * 0.021) * 0.6) * 0.24 +
                    Math.sin(z * 0.032 - x * 0.014) * 0.16;
                const fineUndulation =
                    Math.sin(x * 0.13 + Math.sin(z * 0.11) * 0.55) * 0.55 +
                    Math.sin(z * 0.16 - x * 0.075) * 0.30 +
                    Math.sin((x - z) * 0.21) * 0.15;
                const microTexture =
                    Math.sin(x * 0.34 + Math.sin(z * 0.27) * 0.6) * 0.55 +
                    Math.sin(z * 0.41 - x * 0.19) * 0.30 +
                    Math.sin((x + z) * 0.53) * 0.15;
                sandPositions.setZ(i,
                    // 広い砂丘状の起伏を主役にし、細かな波紋状の凹凸を重ねる。大きな砂丘状の起伏をさらに強調し、遠近どちらからも明確な高低差を感じられるようにする。
                    // 急な段差にはせず、砂丘らしい連続した斜面を保ちながら、明確な高低差をつける。
                    broadRise * 1.45 +
                    fineUndulation * 0.24 +
                    microTexture * 0.045
                );
            }
            sandPositions.needsUpdate = true;
            sandGeometry.computeVertexNormals();
            const sandMaterial = new THREE.MeshStandardMaterial({
                map: sandTexture,
                bumpMap: sandTexture,
                bumpScale: 0.018,
                color: 0xffffff,
                emissive: 0x24190f,
                emissiveIntensity: 0.035,
                roughness: 0.98,
                metalness: 0.0
            });

            // 砂面そのものに、淡い丸・角丸四角形の水面ゆらぎを重ねる。
            // 独立した板ポリゴンや加算合成を使わず、地面から浮いたり発光したりしない。
            const causticUniforms = {
                uCausticTime: { value: 0 },
                uCausticReveal: { value: 0 },
                uCausticCenter: { value: new THREE.Vector2(0, 0) }
            };
            sandMaterial.userData.causticUniforms = causticUniforms;
            sandMaterial.onBeforeCompile = shader => {
                shader.uniforms.uCausticTime = causticUniforms.uCausticTime;
                shader.uniforms.uCausticReveal = causticUniforms.uCausticReveal;
                shader.uniforms.uCausticCenter = causticUniforms.uCausticCenter;

                shader.vertexShader = shader.vertexShader.replace(
                    '#include <common>',
                    '#include <common>\n varying vec3 vCausticWorldPosition;'
                ).replace(
                    '#include <begin_vertex>',
                    '#include <begin_vertex>\n vec4 causticWorldPosition = modelMatrix * vec4(transformed, 1.0);\n vCausticWorldPosition = causticWorldPosition.xyz;'
                );

                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <common>',
                    `#include <common>
                    uniform float uCausticTime;
                    uniform float uCausticReveal;
                    uniform vec2 uCausticCenter;
                    varying vec3 vCausticWorldPosition;

                    float causticRoundBox(vec2 p, vec2 halfSize, float radius) {
                        vec2 q = abs(p) - halfSize + radius;
                        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
                    }
                    float causticTriangle(vec2 p, float size) {
                        const float k = 1.7320508;
                        p.x = abs(p.x) - size;
                        p.y = p.y + size / k;
                        if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
                        p.x -= clamp(p.x, -2.0 * size, 0.0);
                        return -length(p) * sign(p.y);
                    }
                    float causticOutline(float distanceToEdge, float width) {
                        float aa = max(fwidth(distanceToEdge) * 1.35, 0.012);
                        return 1.0 - smoothstep(width - aa, width + aa, abs(distanceToEdge));
                    }
                    float causticHash(vec2 p) {
                        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
                    }
                    float causticField(vec2 worldXZ, vec2 center, float time) {
                        // 32単位のセルごとに独立した輪郭模様を生成。視界全体へ均等に散らす。
                        vec2 local = (worldXZ - center) / 32.0;
                        vec2 baseCell = floor(local);
                        float result = 0.0;
                        for (int y = -2; y <= 2; y++) {
                            for (int x = -2; x <= 2; x++) {
                                vec2 cell = baseCell + vec2(float(x), float(y));
                                float h1 = causticHash(cell + 3.17);
                                float h2 = causticHash(cell + 19.73);
                                float h3 = causticHash(cell + 41.91);
                                vec2 cellOffset = vec2(0.34 + h1 * 0.32, 0.34 + h2 * 0.32);
                                float phase = h3 * 6.2831853;
                                vec2 drift = vec2(sin(time * 0.32 + phase), cos(time * 0.27 + phase * 1.7)) * (0.22 + h2 * 0.42);
                                // セルを観察対象の中心に対して左右対称に散らし、岩の足元にも模様を配置。
                                vec2 patchWorldCenter = center + (cell + cellOffset - 0.5) * 32.0 + drift;
                                float angle = h2 * 3.1415926 + sin(time * 0.19 + phase) * 0.035;
                                float c = cos(angle), sn = sin(angle);
                                vec2 p = mat2(c, -sn, sn, c) * (worldXZ - patchWorldCenter);
                                // 3系統のみ：楕円単独／楕円＋四角／楕円＋三角。
                                // 全体を小型化し、輪郭は細く、重なりの位置と角度に個体差を持たせる。
                                float type = h1;
                                float scale = mix(2.0, 7.4, pow(h2, 1.15));
                                float ellipseAngle = angle + (h3 - 0.5) * 0.22;
                                float ec = cos(ellipseAngle), es = sin(ellipseAngle);
                                vec2 ep = mat2(ec, -es, es, ec) * p;
                                vec2 ellipseRadius = vec2(scale * (0.78 + h3 * 0.30), scale * (0.62 + h2 * 0.22));
                                float ellipseD = length(ep / ellipseRadius) - 1.0;
                                float ellipseLine = causticOutline(ellipseD, 0.028 + h3 * 0.010);
                                float shape = ellipseLine;
                                if (type >= 0.34 && type < 0.68) {
                                    float squareAngle = angle + 0.35 + (h2 - 0.5) * 0.55;
                                    float sc = cos(squareAngle), ss = sin(squareAngle);
                                    vec2 sp = mat2(sc, -ss, ss, sc) * (p - vec2(scale * (0.20 + h3 * 0.12), -scale * (0.16 + h2 * 0.16)));
                                    vec2 squareScale = vec2(scale * (0.62 + h1 * 0.16), scale * (0.58 + h3 * 0.18));
                                    float squareD = causticRoundBox(sp / squareScale, vec2(0.82, 0.82), 0.16);
                                    float squareLine = causticOutline(squareD, 0.026 + h2 * 0.009);
                                    shape = max(ellipseLine, squareLine);
                                } else if (type >= 0.68) {
                                    float triangleAngle = angle - 0.48 + (h3 - 0.5) * 0.62;
                                    float tc = cos(triangleAngle), ts = sin(triangleAngle);
                                    vec2 tp = mat2(tc, -ts, ts, tc) * (p - vec2(-scale * (0.16 + h2 * 0.16), scale * (0.18 + h3 * 0.12)));
                                    float triangleD = causticTriangle(tp / (scale * (0.76 + h1 * 0.16)), 1.0);
                                    float triangleLine = causticOutline(triangleD, 0.030 + h2 * 0.009);
                                    shape = max(ellipseLine, triangleLine);
                                }
                                result = max(result, shape * (0.55 + h3 * 0.25));
                            }
                        }

                        // 岩の近傍には小さな輪郭光を追加。既存の広域模様は保ち、
                        // 岩の足元から周囲へ自然に密度がつながるよう、距離で穏やかに減衰させる。
                        float rockDistance = length(worldXZ);
                        // 岩の実寸が大きくても周辺一帯に小さな輪郭光が届くよう、
                        // 減衰域を広げ、セル間隔を詰める。追加計算は岩近傍だけで行う。
                        float nearRockFade = 1.0 - smoothstep(62.0, 116.0, rockDistance);
                        if (nearRockFade > 0.001) {
                            vec2 fineLocal = worldXZ / 6.2;
                            vec2 fineBaseCell = floor(fineLocal);
                            float fineResult = 0.0;
                            for (int fy = -1; fy <= 1; fy++) {
                                for (int fx = -1; fx <= 1; fx++) {
                                    vec2 fineCell = fineBaseCell + vec2(float(fx), float(fy));
                                    float fh1 = causticHash(fineCell + 73.1);
                                    float fh2 = causticHash(fineCell + 91.7);
                                    float fh3 = causticHash(fineCell + 117.3);
                                    vec2 fineOffset = vec2(0.30 + fh1 * 0.40, 0.30 + fh2 * 0.40);
                                    vec2 fineCenter = (fineCell + fineOffset) * 6.2;
                                    float finePhase = fh3 * 6.2831853;
                                    fineCenter += vec2(
                                        sin(time * 0.38 + finePhase),
                                        cos(time * 0.31 + finePhase * 1.4)
                                    ) * (0.12 + fh2 * 0.22);
                                    float fineAngle = fh2 * 3.1415926 + sin(time * 0.22 + finePhase) * 0.045;
                                    float fc = cos(fineAngle), fs = sin(fineAngle);
                                    vec2 fp = mat2(fc, -fs, fs, fc) * (worldXZ - fineCenter);
                                    float fineSize = mix(0.62, 2.05, fh2);
                                    float fineEllipseAngle = fineAngle + (fh1 - 0.5) * 0.28;
                                    float fec = cos(fineEllipseAngle), fes = sin(fineEllipseAngle);
                                    vec2 fep = mat2(fec, -fes, fes, fec) * fp;
                                    vec2 fer = vec2(fineSize * (0.78 + fh3 * 0.28), fineSize * (0.62 + fh2 * 0.20));
                                    float fed = length(fep / fer) - 1.0;
                                    float fel = causticOutline(fed, 0.022);
                                    float fineShape = fel;
                                    if (fh1 >= 0.34 && fh1 < 0.68) {
                                        vec2 fsp = mat2(fc, -fs, fs, fc) * (fp - vec2(fineSize * 0.18, -fineSize * 0.14));
                                        float fsd = causticRoundBox(fsp / (fineSize * 0.72), vec2(0.82), 0.16);
                                        fineShape = max(fel, causticOutline(fsd, 0.020));
                                    } else if (fh1 >= 0.68) {
                                        vec2 ftp = mat2(fc, -fs, fs, fc) * (fp - vec2(-fineSize * 0.14, fineSize * 0.16));
                                        float ftd = causticTriangle(ftp / (fineSize * 0.78), 1.0);
                                        fineShape = max(fel, causticOutline(ftd, 0.022));
                                    }
                                    fineResult = max(fineResult, fineShape * (0.46 + fh3 * 0.22));
                                }
                            }
                            result = max(result, fineResult * nearRockFade);
                        }
                        return result;
                    }`
                ).replace(
                    '#include <color_fragment>',
                    `#include <color_fragment>
                    // 岩の周囲に固定せず、観察範囲の広い領域へ輪郭だけの光模様を分散。
                    vec2 causticXZ = vCausticWorldPosition.xz;
                    float caustic = causticField(causticXZ, uCausticCenter, uCausticTime) * uCausticReveal;
                    // 塗りつぶさず輪郭だけを砂色より少し明るくする。発光・光線表現は行わない。
                    diffuseColor.rgb += vec3(0.075, 0.078, 0.068) * caustic;`
                );
            };
            sandMaterial.customProgramCacheKey = () => 'drifantheck-fine-small-caustics-rockside-v6';
            seabed = new THREE.Mesh(sandGeometry, sandMaterial);
            seabed.name = 'DrifanTheck-Seabed';
            seabed.rotation.x = -Math.PI / 2;
            // 岩の下端をさらに砂へ沈め、接地感を高める。
            const seabedHeight = -3.68;
            seabed.position.set(0, seabedHeight, 0);
            seabed.frustumCulled = false;
            seabed.renderOrder = 0;
            seabed.userData.floorY = seabedHeight;
            seabed.userData.heightAt = (x, z) => sandSurfaceYAt(x, z);
            seabed.receiveShadow = false;
            scene.add(seabed);

            // 海底の生き物・漂着物。透明化モードで見えることを前提に、
            // 砂面に接する小さなスケールで配置する。
            const floorY = seabedHeight + 0.035;
            // 砂面の起伏と各オブジェクトの接地高を一致させる（PlaneGeometryはZ方向を反転して配置）。
            const sandReliefAt = (x, z) => {
                const localZ = -z;
                const broadRise =
                    Math.sin(x * 0.012 + Math.sin(localZ * 0.009) * 0.7) * 0.48 +
                    Math.sin(localZ * 0.016 - x * 0.006) * 0.32 +
                    Math.sin((x + localZ) * 0.008) * 0.20 +
                    Math.sin(x * 0.026 + Math.sin(localZ * 0.021) * 0.6) * 0.24 +
                    Math.sin(localZ * 0.032 - x * 0.014) * 0.16;
                const fineUndulation =
                    Math.sin(x * 0.13 + Math.sin(localZ * 0.11) * 0.55) * 0.55 +
                    Math.sin(localZ * 0.16 - x * 0.075) * 0.30 +
                    Math.sin((x - localZ) * 0.21) * 0.15;
                const microTexture =
                    Math.sin(x * 0.34 + Math.sin(localZ * 0.27) * 0.6) * 0.55 +
                    Math.sin(localZ * 0.41 - x * 0.19) * 0.30 +
                    Math.sin((x + localZ) * 0.53) * 0.15;
                return broadRise * 1.45 + fineUndulation * 0.24 + microTexture * 0.045;
            };
            const sandSurfaceYAt = (x, z) => seabedHeight + sandReliefAt(x, z) + 0.035;
            const mat = (color, roughness = 0.82, extra = {}) =>
                new THREE.MeshStandardMaterial({ color, roughness, ...extra });
            const shellMat = [
                mat(0x9a7b62, 0.9), mat(0xc3ad91, 0.92), mat(0x786251, 0.9)
            ];
            const sandPebbleMat = [
                mat(0x77766e, 0.96, { flatShading: true }),
                mat(0x59615f, 0.97, { flatShading: true }),
                mat(0x8b8172, 0.96, { flatShading: true }),
                mat(0x4e5555, 0.98, { flatShading: true })
            ];
            // 小石用の形状・材質。InstancedMesh生成より前に必ず定義する。
            const pebbleGeometries = [
                new THREE.OctahedronGeometry(1, 0),
                new THREE.IcosahedronGeometry(1, 0),
                new THREE.DodecahedronGeometry(1, 0),
                new THREE.TetrahedronGeometry(1, 0),
                new THREE.SphereGeometry(1, 10, 7)
            ];
            const pebbleMaterials = sandPebbleMat;
            const creatureMats = {
                shell: mat(0x8a7057, 0.9),
                shellLight: mat(0xb39a79, 0.88),
                shellDark: mat(0x51483f, 0.95),
                crab: mat(0x52675f, 0.82),
                crabDark: mat(0x354b49, 0.86),
                crabSpot: mat(0x9a8278, 0.9),
                leg: mat(0x78645b, 0.88),
                fish: mat(0x887b65, 0.88),
                fishLight: mat(0xb5a78d, 0.84),
                fin: mat(0x9b907c, 0.78, { transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
                eye: mat(0x111a1a, 0.25),
                star: mat(0x9a765e, 0.9),
                starLight: mat(0xc0a080, 0.9),
                seaweed: mat(0x536b58, 0.92),
                seaweedLight: mat(0x77866a, 0.9),
                wood: mat(0x625344, 0.98),
                woodLight: mat(0x8a735a, 0.95)
            };
            const addEllipsoid = (group, geometry, material, position, scale, rotation) => {
                const mesh = new THREE.Mesh(geometry, material);
                mesh.position.set(position[0], position[1], position[2]);
                mesh.scale.set(scale[0], scale[1], scale[2]);
                if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
                group.add(mesh);
                return mesh;
            };
            const sphereGeo = new THREE.SphereGeometry(1, 12, 9);
            const smallSphereGeo = new THREE.SphereGeometry(1, 8, 6);
            const addSegment = (group, a, b, radius, material, radial = 7) => {
                const start = new THREE.Vector3(a[0], a[1], a[2]);
                const end = new THREE.Vector3(b[0], b[1], b[2]);
                const delta = new THREE.Vector3().subVectors(end, start);
                const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius, delta.length(), radial), material);
                mesh.position.copy(start).add(end).multiplyScalar(0.5);
                mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
                group.add(mesh);
                addEllipsoid(group, smallSphereGeo, material, b, [radius * 1.08, radius * 1.08, radius * 1.08]);
                return mesh;
            };
            const randomFloorPoint = (minRadius = 18, maxRadius = 108) => {
                const angle = Math.random() * Math.PI * 2;
                const radius = minRadius + Math.random() * (maxRadius - minRadius);
                const x = Math.cos(angle) * radius;
                const z = Math.sin(angle) * radius * 0.68;
                return [x, sandSurfaceYAt(x, z), z];
            };
            // 海底オブジェクト全体（石・貝・海藻・流木）は、岩の周辺〜視認しやすい範囲を主にする。
            // 遠景にも少数を残し、砂地全域が空っぽに見えないようにする。
            const reservedCreaturePositions = [];
            // 岩の周辺に生息場所を作るため、岩のすぐ外側に配置する方向別の輪郭を一度だけ計測。
            // 岩の実メッシュをワールド座標へ変換し、砂面近くの頂点から方位別の最大半径を作る。
            const rockFootprintBins = 144;
            const rockFootprint = new Array(rockFootprintBins).fill(0);
            if (rock && rock.geometry && rock.geometry.attributes && rock.geometry.attributes.position) {
                rock.updateMatrixWorld(true);
                const rockPosition = rock.geometry.attributes.position;
                const vertex = new THREE.Vector3();
                for (let i = 0; i < rockPosition.count; i++) {
                    vertex.fromBufferAttribute(rockPosition, i);
                    rock.localToWorld(vertex);
                    if (vertex.y > floorY + 1.35) continue;
                    const angle = Math.atan2(vertex.x - rock.position.x, vertex.z - rock.position.z);
                    const bin = (Math.round(((angle + Math.PI) / (Math.PI * 2)) * rockFootprintBins) + rockFootprintBins) % rockFootprintBins;
                    const radius = Math.hypot(vertex.x - rock.position.x, vertex.z - rock.position.z);
                    if (radius > rockFootprint[bin]) rockFootprint[bin] = radius;
                }
            }
            // 頂点のない方位は隣接値から補間し、ギザギザした配置境界を作らない。
            const measuredFootprint = rockFootprint.slice();
            for (let i = 0; i < rockFootprintBins; i++) {
                if (measuredFootprint[i] > 0.01) continue;
                let left = 1, right = 1;
                while (left < 12 && measuredFootprint[(i - left + rockFootprintBins) % rockFootprintBins] <= 0.01) left++;
                while (right < 12 && measuredFootprint[(i + right) % rockFootprintBins] <= 0.01) right++;
                const a = measuredFootprint[(i - left + rockFootprintBins) % rockFootprintBins] || 4.2;
                const b = measuredFootprint[(i + right) % rockFootprintBins] || 4.2;
                rockFootprint[i] = (a + b) * 0.5;
            }
            for (let i = 0; i < rockFootprintBins; i++) {
                const prev = rockFootprint[(i - 1 + rockFootprintBins) % rockFootprintBins];
                const next = rockFootprint[(i + 1) % rockFootprintBins];
                rockFootprint[i] = Math.max(0, rockFootprint[i] * 0.5 + (prev + next) * 0.25);
            }
            const rockBoundaryAt = (x, z) => {
                if (!rock) return 4.2;
                const angle = Math.atan2(x - rock.position.x, z - rock.position.z);
                const t = ((angle + Math.PI) / (Math.PI * 2)) * rockFootprintBins;
                const i0 = Math.floor(t) % rockFootprintBins;
                const mix = t - Math.floor(t);
                return rockFootprint[i0] * (1 - mix) + rockFootprint[(i0 + 1) % rockFootprintBins] * mix;
            };
            const physicsIndex = window.DrifanSeabedPhysics;
            if (physicsIndex) {
                physicsIndex.rock = {
                    x: rock ? rock.position.x : 0,
                    z: rock ? rock.position.z : 0,
                    radius: Math.max(...rockFootprint) + 0.72,
                    footprint: rockFootprint.slice(),
                    bins: rockFootprintBins
                };
            }
            const rocksidePoint = (angle, extraMin = 0.9, extraMax = 6.2) => {
                const gap = extraMin + Math.random() * (extraMax - extraMin);
                // 初期化順の変更や部分的な再生成で岩がまだ無い場合も例外にせず、
                // 中心原点・安全な仮輪郭を使って配置を継続する。
                const centerX = rock ? rock.position.x : 0;
                const centerZ = rock ? rock.position.z : 0;
                const radius = rockBoundaryAt(centerX + Math.sin(angle), centerZ + Math.cos(angle)) + gap;
                return [
                    centerX + Math.sin(angle) * radius,
                    sandSurfaceYAt(centerX + Math.sin(angle) * radius, centerZ + Math.cos(angle) * radius),
                    centerZ + Math.cos(angle) * radius
                ];
            };
            // 固定された距離帯を廃止し、近景から遠景まで連続的に密度が下がる分布にする。
            // 岩のすぐ外側に生息場所を作るため、岩周辺専用の小さな群落中心を用意。
            // 中心を同じ半径に並べず、角度・距離をずらして円形の配置境界を防ぐ。
            const rocksideScatterCenters = Array.from({ length: 9 }, () => {
                const angle = Math.random() * Math.PI * 2;
                const radius = 19 + Math.random() * 13;
                return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius * 0.72 };
            });
            // 既存の広域群落も残し、岩周辺だけに密集しすぎないよう二層で配置。
            const seabedScatterCenters = Array.from({ length: 12 }, () => {
                const angle = Math.random() * Math.PI * 2;
                const radius = 28 + Math.pow(Math.random(), 1.45) * 82;
                return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius * 0.72 };
            });
            const randomNonLivingFloorPoint = (clearance = 2.6, habitat = 'general', slot = 0) => {
                let x = 0, z = 0, valid = false;
                for (let attempt = 0; attempt < 72; attempt++) {
                    if (habitat === 'rockside') {
                        // 岩周辺枠は確率抽選にせず、角度をずらした専用スロットへ必ず配置する。
                        // 最初の約2/3を初期カメラ側（+Z）に確保し、残りを側面・背面へ散らす。
                        const frontSlots = 24;
                        let angle;
                        if (slot < frontSlots) {
                            angle = -1.28 + (slot / Math.max(1, frontSlots - 1)) * 2.56;
                        } else {
                            angle = ((slot - frontSlots) * 2.3999632297) % (Math.PI * 2);
                        }
                        angle += (Math.random() - 0.5) * 0.16;
                        const point = rocksidePoint(angle, 0.85, 6.8);
                        x = point[0];
                        z = point[2];
                    } else {
                        const angle = Math.random() * Math.PI * 2;
                        const roll = Math.random();
                        if (roll < 0.24) {
                            const center = rocksideScatterCenters[Math.floor(Math.random() * rocksideScatterCenters.length)];
                            const localAngle = Math.random() * Math.PI * 2;
                            const localRadius = 1.8 + Math.pow(Math.random(), 0.78) * 7.2;
                            x = center.x + Math.cos(localAngle) * localRadius;
                            z = center.z + Math.sin(localAngle) * localRadius;
                        } else if (roll < 0.40) {
                            const radius = 15 + Math.pow(Math.random(), 0.82) * 27;
                            x = Math.cos(angle) * radius;
                            z = Math.sin(angle) * radius * 0.72;
                        } else if (roll < 0.64) {
                            const center = seabedScatterCenters[Math.floor(Math.random() * seabedScatterCenters.length)];
                            const localAngle = Math.random() * Math.PI * 2;
                            const localRadius = 5 + Math.pow(Math.random(), 0.72) * (10 + Math.random() * 10);
                            x = center.x + Math.cos(localAngle) * localRadius;
                            z = center.z + Math.sin(localAngle) * localRadius;
                        } else {
                            const radius = 12 + 218 * Math.pow(Math.random(), 2.15);
                            x = Math.cos(angle) * radius;
                            z = Math.sin(angle) * radius * 0.72;
                        }
                    }
                    // 岩の実メッシュから計測した方位別の輪郭＋最小安全余白だけを避ける。
                    const rockDx = x - (rock ? rock.position.x : 0);
                    const rockDz = z - (rock ? rock.position.z : 0);
                    if (Math.hypot(rockDx, rockDz) < rockBoundaryAt(x, z) + 0.82) continue;
                    valid = reservedCreaturePositions.every(point => {
                        const dx = x - point.x, dz = z - point.z;
                        return dx * dx + dz * dz > (clearance + point.radius * 0.45) ** 2;
                    });
                    if (valid) break;
                }
                return [x, sandSurfaceYAt(x, z), z];
            };

            // デフォルメしたヤドカリ：丸い殻、大きめの目、小さくまとまった脚。
            function makeLimbSegment(group, start, end, radiusStart, radiusEnd, material) {
                // 関節間を直線の棒にせず、ゆるく湾曲した先細りの外骨格として造形。
                const a = new THREE.Vector3(start[0], start[1], start[2]);
                const b = new THREE.Vector3(end[0], end[1], end[2]);
                const delta = new THREE.Vector3().subVectors(b, a);
                const side = new THREE.Vector3(-delta.z, 0, delta.x).normalize();
                if (side.lengthSq() < 0.001) side.set(1, 0, 0);
                const mid = a.clone().add(b).multiplyScalar(0.5).add(side.multiplyScalar(delta.length() * 0.055));
                const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
                const segments = 7, radial = 8;
                const frames = curve.computeFrenetFrames(segments, false);
                const positions = [], indices = [];
                for (let i = 0; i <= segments; i++) {
                    const t = i / segments;
                    const point = curve.getPointAt(t);
                    const radius = radiusStart * (1 - t) + radiusEnd * t;
                    for (let j = 0; j <= radial; j++) {
                        const angle = j / radial * Math.PI * 2;
                        const normal = frames.normals[i].clone().multiplyScalar(Math.cos(angle))
                            .add(frames.binormals[i].clone().multiplyScalar(Math.sin(angle)));
                        const v = point.clone().addScaledVector(normal, radius);
                        positions.push(v.x, v.y, v.z);
                        if (i < segments && j < radial) {
                            const n = i * (radial + 1) + j;
                            indices.push(n, n + radial + 1, n + 1, n + 1, n + radial + 1, n + radial + 2);
                        }
                    }
                }
                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                geo.setIndex(indices);
                geo.computeVertexNormals();
                const mesh = new THREE.Mesh(geo, material);
                group.add(mesh);
                return mesh;
            }

            function makeCrabCarapace(material) {
                // 薄い押し出し板ではなく、前後左右に丸みを持つ立体的な背甲。
                const shell = new THREE.Group();
                const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), material);
                dome.scale.set(0.78, 0.34, 0.58);
                dome.position.set(0, 0.22, 0);
                shell.add(dome);
                const lowerRim = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.035, 8, 32), creatureMats.crabDark);
                lowerRim.rotation.x = Math.PI / 2;
                lowerRim.scale.set(1.38, 0.91, 1);
                lowerRim.position.y = 0.105;
                shell.add(lowerRim);
                return shell;
            }

            function makeCrabClaw(group, side, size, center) {
                // 掌はカニの背甲と同じ「ふくらみのある楕円」。薄い円盤にはしない。
                // center を渡すことで、カニでは腕の先端、ヤドカリでは前半身の横へ正確につなぐ。
                const clawCenter = center || [side * 0.48, 0.19, -0.43];
                const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), creatureMats.crab);
                palm.scale.set(0.125 * size, 0.092 * size, 0.145 * size);
                palm.position.set(clawCenter[0], clawCenter[1], clawCenter[2]);
                group.add(palm);

                // 掌の前端に小さな関節状のつなぎを置き、指が浮いて見えるのを防ぐ。
                const knuckle = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), creatureMats.crabDark);
                knuckle.scale.set(0.073 * size, 0.060 * size, 0.068 * size);
                knuckle.position.set(clawCenter[0], clawCenter[1] - 0.006 * size, clawCenter[2] - 0.105 * size);
                group.add(knuckle);

                const pincer = new THREE.Group();
                pincer.position.set(clawCenter[0], clawCenter[1], clawCenter[2]);
                pincer.scale.setScalar(size);
                group.add(pincer);

                // 2本の指は掌から自然に生え、先端だけが向かい合う。
                // 指の根元は太く、先端へ滑らかに細くなる。上下の間隔を保ち、閉じた棒に見せない。
                const fingerMat = creatureMats.shellLight;
                makeLimbSegment(pincer, [0, 0.045, -0.105], [side * 0.012, 0.026, -0.285], 0.026, 0.0045, fingerMat);
                makeLimbSegment(pincer, [0, -0.045, -0.105], [side * 0.012, -0.026, -0.285], 0.026, 0.0045, fingerMat);
                return palm;
            }

            function makeHermitCrab() {
                const g = new THREE.Group();
                // 殻は巻貝型の螺塔を持つ一体形状。腹部は殻の中に隠す。
                const shellProfile = [
                    new THREE.Vector2(0.00, -0.62), new THREE.Vector2(0.18, -0.58),
                    new THREE.Vector2(0.34, -0.43), new THREE.Vector2(0.43, -0.20),
                    new THREE.Vector2(0.42, 0.02), new THREE.Vector2(0.32, 0.23),
                    new THREE.Vector2(0.20, 0.39), new THREE.Vector2(0.08, 0.49),
                    new THREE.Vector2(0.00, 0.52)
                ];
                const shellGeo = new THREE.LatheGeometry(shellProfile, 28);
                shellGeo.rotateX(Math.PI / 2);
                shellGeo.computeVertexNormals();
                const shell = new THREE.Mesh(shellGeo, creatureMats.shell);
                shell.position.set(0, 0.43, 0.27);
                shell.rotation.z = -0.10;
                g.add(shell);
                // 巻き貝の成長筋を少数の細い弧で表現。
                for (let ridge = 0; ridge < 3; ridge++) {
                    const curve = new THREE.CatmullRomCurve3([
                        new THREE.Vector3(-0.24 + ridge * 0.07, 0.52, 0.10),
                        new THREE.Vector3(-0.28 + ridge * 0.08, 0.68, 0.31),
                        new THREE.Vector3(-0.12 + ridge * 0.08, 0.72, 0.52),
                        new THREE.Vector3(0.05 + ridge * 0.06, 0.62, 0.63)
                    ]);
                    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.009, 5, false), creatureMats.shellLight));
                }
                // 殻口の縁。
                const aperture = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 24), creatureMats.shellDark);
                aperture.position.set(0, 0.35, -0.20);
                aperture.rotation.x = Math.PI / 2;
                aperture.scale.set(0.88, 1.0, 1);
                g.add(aperture);

                // 前半身は小さな硬い頭胸部。左右のハサミは大きさを変える。
                const frontShape = new THREE.Shape();
                frontShape.moveTo(-0.25, -0.18);
                frontShape.quadraticCurveTo(-0.34, 0.04, -0.18, 0.20);
                frontShape.quadraticCurveTo(0, 0.28, 0.18, 0.20);
                frontShape.quadraticCurveTo(0.34, 0.04, 0.25, -0.18);
                frontShape.quadraticCurveTo(0, -0.29, -0.25, -0.18);
                // 頭胸部は薄い押し出し板をやめ、丸みのある立体形状に。
                const front = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), creatureMats.crab);
                front.scale.set(0.34, 0.255, 0.31);
                front.position.set(0, 0.22, -0.31);
                g.add(front);
                // 額と口元に丸みを加え、殻口から前半身が自然につながるようにする。
                addEllipsoid(g, sphereGeo, creatureMats.crabDark, [0, 0.115, -0.49], [0.205, 0.105, 0.105]);
                addEllipsoid(g, sphereGeo, creatureMats.crab, [0, 0.285, -0.48], [0.245, 0.105, 0.12]);

                const eyes = [];
                for (const side of [-1, 1]) {
                    const eyeStalk = new THREE.Group();
                    eyeStalk.position.set(side * 0.12, 0.30, -0.46);
                    makeLimbSegment(eyeStalk, [0, 0, 0], [side * 0.02, 0.085, -0.012], 0.018, 0.012, creatureMats.leg);
                    const eye = new THREE.Mesh(smallSphereGeo, creatureMats.eye);
                    eye.scale.set(0.072, 0.072, 0.072);
                    eye.position.set(side * 0.025, 0.14, -0.02);
                    eyeStalk.add(eye);
                    g.add(eyeStalk);
                    eyes.push(eyeStalk);
                    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.012, 0.16, 5), creatureMats.shellLight);
                    antenna.position.set(side * 0.08, 0.36, -0.49);
                    antenna.rotation.set(-0.55, 0, side * 0.25);
                    g.add(antenna);
                }
                const legs = [];
                for (const side of [-1, 1]) {
                    // 3対の見える歩脚を、甲羅の左右から扇状に張り出させる。
                    for (let i = 0; i < 3; i++) {
                        const leg = new THREE.Group();
                        const foreAft = i - 1;
                        leg.position.set(side * 0.25, 0.16, -0.28 + i * 0.19);
                        const knee = [side * 0.16, -0.018, foreAft * 0.045];
                        const ankle = [side * 0.29, -0.058, foreAft * 0.080];
                        const toe = [side * 0.39, -0.098, foreAft * 0.112];
                        makeLimbSegment(leg, [0, 0, 0], knee, 0.040, 0.030, creatureMats.crabDark);
                        makeLimbSegment(leg, knee, ankle, 0.029, 0.018, creatureMats.leg);
                        makeLimbSegment(leg, ankle, toe, 0.018, 0.005, creatureMats.leg);
                        const foot = new THREE.Mesh(smallSphereGeo, creatureMats.leg);
                        foot.scale.set(0.012, 0.010, 0.026);
                        foot.position.set(toe[0] + side * 0.01, toe[1] - 0.003, toe[2] + foreAft * 0.012);
                        leg.add(foot);
                        g.add(leg);
                        legs.push(leg);
                    }
                }
                makeCrabClaw(g, -1, 1.16);
                makeCrabClaw(g, 1, 0.88);
                g.userData.limbMeshes = legs;
                g.scale.setScalar((0.90 + Math.random() * 0.13) * 1.5);
                g.rotation.y = Math.random() * Math.PI * 2;
                return g;
            }

            function makeShoreCrab() {
                const g = new THREE.Group();
                // 背甲は一体の丸いドーム。薄い板と貼り付け半球の二重構造を廃止。
                g.add(makeCrabCarapace(creatureMats.crab));

                // 眼柄は細く短く、先端の複眼は小さく。
                for (const side of [-1, 1]) {
                    const eyeStalk = new THREE.Group();
                    eyeStalk.position.set(side * 0.25, 0.31, -0.37);
                    makeLimbSegment(eyeStalk, [0, 0, 0], [side * 0.015, 0.105, -0.015], 0.022, 0.014, creatureMats.leg);
                    const eye = new THREE.Mesh(smallSphereGeo, creatureMats.eye);
                    eye.scale.set(0.058, 0.058, 0.058);
                    eye.position.set(side * 0.02, 0.10, -0.018);
                    eyeStalk.add(eye);
                    g.add(eyeStalk);
                }

                const legs = [];
                // 4対の歩脚を甲羅の左右から張り出させ、節の位置と足先を読み取りやすくする。
                for (const side of [-1, 1]) {
                    for (let i = 0; i < 4; i++) {
                        const leg = new THREE.Group();
                        const foreAft = i - 1.5;
                        leg.position.set(side * 0.62, 0.115, -0.31 + i * 0.205);
                        const knee = [side * 0.18, -0.005, foreAft * 0.050];
                        const ankle = [side * 0.34, -0.048, foreAft * 0.092];
                        const toe = [side * 0.45, -0.088, foreAft * 0.128];
                        makeLimbSegment(leg, [0, 0, 0], knee, 0.045, 0.033, creatureMats.crabDark);
                        makeLimbSegment(leg, knee, ankle, 0.032, 0.020, creatureMats.leg);
                        makeLimbSegment(leg, ankle, toe, 0.020, 0.0055, creatureMats.leg);
                        const foot = new THREE.Mesh(smallSphereGeo, creatureMats.leg);
                        foot.scale.set(0.014, 0.011, 0.030);
                        foot.position.set(toe[0] + side * 0.012, toe[1] - 0.004, toe[2] + foreAft * 0.014);
                        foot.rotation.y = side * -0.16;
                        leg.add(foot);
                        g.add(leg);
                        legs.push(leg);
                    }
                }
                // 前方のハサミは歩脚と分けて見えるよう、腕から手掌へつなぐ。
                for (const side of [-1, 1]) {
                    const arm = new THREE.Group();
                    arm.position.set(side * 0.43, 0.20, -0.28);
                    makeLimbSegment(arm, [0, 0, 0], [side * 0.20, 0.02, -0.17], 0.052, 0.040, creatureMats.crabDark);
                    makeLimbSegment(arm, [side * 0.20, 0.02, -0.17], [side * 0.30, -0.015, -0.28], 0.040, 0.030, creatureMats.leg);
                    g.add(arm);
                }
                makeCrabClaw(g, -1, 1.18, [-0.73, 0.185, -0.56]);
                makeCrabClaw(g, 1, 1.02, [0.73, 0.185, -0.56]);
                // 腹部の折りたたまれた小さな板（腹節）を下面に。
                const abdomenShape = new THREE.Shape();
                abdomenShape.moveTo(-0.16, 0.12);
                abdomenShape.quadraticCurveTo(0, -0.20, 0.16, 0.12);
                abdomenShape.lineTo(-0.16, 0.12);
                const abdomenGeo = new THREE.ExtrudeGeometry(abdomenShape, { depth: 0.045, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.015, bevelThickness: 0.012 });
                abdomenGeo.rotateX(-Math.PI / 2);
                const abdomen = new THREE.Mesh(abdomenGeo, creatureMats.crabDark);
                abdomen.position.set(0, 0.10, 0.22);
                g.add(abdomen);

                g.userData.limbMeshes = legs;
                g.scale.setScalar((0.88 + Math.random() * 0.16) * 1.5);
                g.rotation.y = Math.random() * Math.PI * 2;
                return g;
            }

            // 砂底性の小型ハゼ：前後2基の背びれ、胸びれ、腹びれの吸盤感を表現。
            function makeGoby() {
                const g = new THREE.Group();
                addEllipsoid(g, sphereGeo, creatureMats.fish, [0, 0.18, 0], [0.25, 0.16, 0.62], [0, 0, 0]);
                addEllipsoid(g, sphereGeo, creatureMats.fishLight, [0, 0.19, -0.18], [0.225, 0.135, 0.40]);
                // 頭と頬のまだら模様
                addEllipsoid(g, sphereGeo, creatureMats.fish, [0, 0.17, -0.43], [0.24, 0.16, 0.24]);
                for (let i = 0; i < 11; i++) {
                    const x = (Math.random() - 0.5) * 0.32;
                    const z = -0.25 + Math.random() * 0.65;
                    addEllipsoid(g, smallSphereGeo, creatureMats.crabDark, [x, 0.29, z],
                        [0.018, 0.008, 0.025 + Math.random() * 0.018]);
                }
                // 目は頭の上寄りで、左右に離す
                for (const side of [-1, 1]) {
                    addEllipsoid(g, smallSphereGeo, creatureMats.eye, [side * 0.17, 0.30, -0.48], [0.047, 0.047, 0.047]);
                    addEllipsoid(g, smallSphereGeo, creatureMats.fishLight, [side * 0.18, 0.31, -0.50], [0.015, 0.015, 0.015]);
                    // 胸びれ
                    const finShape = new THREE.Shape();
                    finShape.moveTo(0, 0);
                    finShape.quadraticCurveTo(side * 0.30, 0.10, side * 0.42, -0.16);
                    finShape.quadraticCurveTo(side * 0.18, -0.12, 0, 0);
                    const fin = new THREE.Mesh(new THREE.ShapeGeometry(finShape), creatureMats.fin);
                    fin.position.set(side * 0.16, 0.17, -0.08);
                    fin.rotation.y = side * Math.PI / 2;
                    g.add(fin);
                }
                // 2つの背びれ（前方は低く、後方は長め）
                for (const finData of [{z:-0.28, len:0.25, h:0.13},{z:0.18, len:0.48, h:0.18}]) {
                    const shape = new THREE.Shape();
                    shape.moveTo(-finData.len * 0.5, 0);
                    shape.quadraticCurveTo(0, finData.h * 1.25, finData.len * 0.5, 0);
                    shape.lineTo(-finData.len * 0.5, 0);
                    const fin = new THREE.Mesh(new THREE.ShapeGeometry(shape), creatureMats.fin);
                    fin.position.set(0, 0.30, finData.z);
                    g.add(fin);
                }
                // 尾びれ
                const tailShape = new THREE.Shape();
                tailShape.moveTo(0, 0);
                tailShape.quadraticCurveTo(-0.24, 0.20, -0.25, 0.30);
                tailShape.quadraticCurveTo(0, 0.20, 0.25, 0.30);
                tailShape.quadraticCurveTo(0.24, 0.12, 0, 0);
                const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailShape), creatureMats.fin);
                tail.position.set(0, 0.18, 0.55);
                g.add(tail);
                // 腹びれは左右が寄った小さな吸盤状
                addEllipsoid(g, sphereGeo, creatureMats.fishLight, [0, 0.075, -0.18], [0.105, 0.025, 0.13]);
                g.userData.finMeshes = g.children.filter(child => child.geometry && child.geometry.type === 'ShapeGeometry');
                g.scale.setScalar((0.78 + Math.random() * 0.12) * 1.5);
                g.rotation.y = Math.random() * Math.PI * 2;
                return g;
            }

            // 五腕のヒトデ：体の輪郭と表面模様を同じ座標系で生成し、腕の向きのずれを防ぐ。
            function makeStarfish() {
                const g = new THREE.Group();
                const shape = new THREE.Shape();
                const points = [];
                for (let i = 0; i < 10; i++) {
                    const angle = -Math.PI / 2 + i * Math.PI / 5;
                    const radius = i % 2 === 0 ? 0.59 : 0.245;
                    points.push(new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius));
                }
                const midpoints = points.map((p, i) => p.clone().add(points[(i + 1) % points.length]).multiplyScalar(0.5));
                shape.moveTo(midpoints[midpoints.length - 1].x, midpoints[midpoints.length - 1].y);
                for (let i = 0; i < points.length; i++) {
                    shape.quadraticCurveTo(points[i].x, points[i].y, midpoints[i].x, midpoints[i].y);
                }
                shape.closePath();

                // ExtrudeGeometryの+Z面を上面(+Y)に向ける回転を維持。
                // この回転では元Shapeの+Yがワールドローカル-Zになるため、模様側も同じ変換を使う。
                const starGeo = new THREE.ExtrudeGeometry(shape, {
                    depth: 0.042, bevelEnabled: true, bevelSegments: 3, steps: 1,
                    bevelSize: 0.026, bevelThickness: 0.018, curveSegments: 16
                });
                starGeo.rotateX(-Math.PI / 2);
                const bodyMat = creatureMats.star.clone();
                bodyMat.side = THREE.DoubleSide;
                bodyMat.color.offsetHSL((Math.random() - 0.5) * 0.035, 0.025, (Math.random() - 0.5) * 0.045);
                const body = new THREE.Mesh(starGeo, bodyMat);
                body.position.y = 0.018;
                g.add(body);

                // 中央盤は低く滑らかにし、腕の付け根と自然につなぐ。
                const centerMat = creatureMats.starLight.clone();
                centerMat.color.copy(bodyMat.color).lerp(new THREE.Color(0xd9b99a), 0.34);
                const centralDisc = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), centerMat);
                centralDisc.scale.set(0.17, 0.034, 0.17);
                centralDisc.position.set(0, 0.079, 0);
                g.add(centralDisc);

                // 5本の腕それぞれに、腕の中心線と平行な細い表面模様を置く。
                // 体の輪郭と同じくZ方向を反転させ、模様が隣の腕へずれないようにする。
                const patternMat = creatureMats.starLight.clone();
                patternMat.color.copy(bodyMat.color).lerp(new THREE.Color(0xe0c3a5), 0.48);
                const finePatternMat = creatureMats.shellLight.clone();
                finePatternMat.color.copy(bodyMat.color).lerp(new THREE.Color(0x6f5548), 0.22);
                for (let arm = 0; arm < 5; arm++) {
                    const angle = -Math.PI / 2 + arm * Math.PI * 2 / 5;
                    const dirX = Math.cos(angle);
                    const dirZ = -Math.sin(angle);
                    const sideX = -dirZ;
                    const sideZ = dirX;

                    for (let stripe = -1; stripe <= 1; stripe++) {
                        const offset = stripe * 0.045;
                        const startR = 0.13 + Math.abs(stripe) * 0.025;
                        const endR = stripe === 0 ? 0.49 : 0.405;
                        const curvePoints = [];
                        for (let step = 0; step <= 8; step++) {
                            const t = step / 8;
                            const r = startR + (endR - startR) * t;
                            const lateral = offset * (0.45 + t * 0.85);
                            curvePoints.push(new THREE.Vector3(
                                dirX * r + sideX * lateral,
                                0.086 + Math.sin(t * Math.PI) * 0.006,
                                dirZ * r + sideZ * lateral
                            ));
                        }
                        const curve = new THREE.CatmullRomCurve3(curvePoints);
                        g.add(new THREE.Mesh(
                            new THREE.TubeGeometry(curve, 18, stripe === 0 ? 0.0055 : 0.0038, 5, false),
                            stripe === 0 ? patternMat : finePatternMat
                        ));
                    }

                    // 表面の粒は丸い節に見えないよう数を減らし、低く扁平な小斑点にする。
                    for (let i = 1; i <= 3; i++) {
                        const r = 0.19 + i * 0.075;
                        const spot = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), patternMat);
                        spot.scale.set(0.018, 0.006, 0.027);
                        spot.position.set(dirX * r, 0.087, dirZ * r);
                        spot.rotation.y = -angle;
                        g.add(spot);
                    }
                }

                g.scale.setScalar((0.72 + Math.random() * 0.2) * 1.5);
                g.rotation.y = Math.random() * Math.PI * 2;
                return g;
            }

            // 生き物も距離帯の境界を作らず、近くから遠くへ連続して分布させる。
            const creatureHabitatCenters = Array.from({ length: 5 }, () => {
                const angle = Math.random() * Math.PI * 2;
                const radius = 18 + Math.pow(Math.random(), 1.35) * 76;
                return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius * 0.72 };
            });
            let nearRockCreatureIndex = 0;
            function randomCreatureFloorPoint(name, nearRock = false, bodyRadius = 0.8) {
                let x = 0, z = 0, valid = false;
                for (let attempt = 0; attempt < 120; attempt++) {
                    if (nearRock) {
                        // 個体ごとの体格ぶん岩から離し、初期カメラ側の4枠へ配置。
                        const slots = [-1.12, -0.38, 0.38, 1.12];
                        const angle = slots[nearRockCreatureIndex % slots.length] + (Math.random() - 0.5) * 0.16;
                        const point = rocksidePoint(angle, bodyRadius + 0.38, bodyRadius + 3.4);
                        x = point[0];
                        z = point[2];
                    } else {
                        const angle = Math.random() * Math.PI * 2;
                        if (Math.random() < 0.3) {
                            const center = creatureHabitatCenters[Math.floor(Math.random() * creatureHabitatCenters.length)];
                            const localAngle = Math.random() * Math.PI * 2;
                            const radius = 4 + Math.pow(Math.random(), 0.75) * 13;
                            x = center.x + Math.cos(localAngle) * radius;
                            z = center.z + Math.sin(localAngle) * radius;
                        } else {
                            const radius = 14 + 132 * Math.pow(Math.random(), 1.75);
                            x = Math.cos(angle) * radius;
                            z = Math.sin(angle) * radius * 0.72;
                        }
                    }
                    const rockDx = x - (rock ? rock.position.x : 0);
                    const rockDz = z - (rock ? rock.position.z : 0);
                    if (Math.hypot(rockDx, rockDz) < rockBoundaryAt(x, z) + bodyRadius + 0.34) continue;
                    // 自分と既存個体の体半径を合算して、生成時点から貫通を防止。
                    valid = reservedCreaturePositions.every(point => {
                        const dx = x - point.x, dz = z - point.z;
                        return dx * dx + dz * dz > (bodyRadius + point.radius + 0.28) ** 2;
                    });
                    if (valid) break;
                }
                if (nearRock) nearRockCreatureIndex++;
                return [x, sandSurfaceYAt(x, z), z];
            }
            function placeCreature(group, name, nearRock = false, sizeMultiplier = 1) {
                // 既存の最大サイズはそのままにし、追加個体だけを小型化できる。
                group.scale.multiplyScalar(sizeMultiplier);
                const motionKind = name.includes('Goby') ? 'fish'
                    : name.includes('Starfish') ? 'starfish'
                    : name.includes('Hermit') ? 'hermit' : 'crab';
                const scale = Math.max(0.2, group.scale.x);
                const bodyRadius = (motionKind === 'fish' ? 0.42
                    : motionKind === 'starfish' ? 0.38
                    : motionKind === 'hermit' ? 0.78 : 0.82) * scale;
                const p = randomCreatureFloorPoint(name, nearRock, bodyRadius);
                group.position.set(p[0], p[1], p[2]);

                reservedCreaturePositions.push({ x: p[0], z: p[2], radius: bodyRadius });
                group.name = name;
                group.userData.isSeabedLife = true;
                group.userData.baseY = p[1];
                group.userData.baseX = p[0];
                group.userData.baseZ = p[2];
                group.userData.baseRotationY = group.rotation.y;
                group.userData.motionPhase = Math.random() * Math.PI * 2;
                group.userData.motionKind = motionKind;
                group.userData.collisionRadius = bodyRadius;
                group.userData.heading = group.rotation.y;
                group.userData.wanderHeading = group.rotation.y;
                group.userData.velocityX = 0;
                group.userData.velocityZ = 0;
                // 混雑時に急旋回を誘発しないよう、移動速度もわずかに抑える。
                group.userData.moveSpeed = motionKind === 'fish'
                    ? (0.78 + Math.random() * 0.42) * 0.88
                    : motionKind === 'crab' ? (0.38 + Math.random() * 0.30) * 0.84
                    : motionKind === 'hermit' ? (0.24 + Math.random() * 0.20) * 0.84
                    : (0.035 + Math.random() * 0.035) * 0.82;
                // 旋回は全体に穏やかにし、旋回中も個体ごとに速度を変化させる。
                group.userData.turnRate = motionKind === 'fish' ? 1.42
                    : motionKind === 'starfish' ? 0.22
                    : motionKind === 'hermit' ? 0.66 : 0.82;
                group.userData.turnRateBase = group.userData.turnRate;
                group.userData.turnRateCurrent = group.userData.turnRate * (0.82 + Math.random() * 0.30);
                group.userData.turnRateTarget = group.userData.turnRateCurrent;
                group.userData.nextTurnRateChange = Math.random() * 1.1;
                group.userData.escapeUntil = 0;
                group.userData.escapeHeading = group.rotation.y;
                group.userData.wanderRadius = motionKind === 'fish' ? 16 + Math.random() * 10
                    : motionKind === 'crab' ? 7 + Math.random() * 5
                    : motionKind === 'hermit' ? 5 + Math.random() * 4 : 2.0;
                group.userData.nextWanderChange = Math.random() * 2.2;
                group.userData.nextMoveDecision = Math.random() * 1.8;
                group.userData.isMoving = true;
                group.userData.gaitPhase = Math.random() * Math.PI * 2;
                scene.add(group);
                seabedAnimatedObjects.push(group);
            }

            // 個体数は控えめ。個体ごとに大きさ・向き・場所を変える。
            // のぞいた直後に4種類を見つけられるよう、代表個体だけ初期視点の近くへ。
            // 追加のハゼは広い砂地の別の場所に自然に散らす。
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab', true);
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab', true);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab', true);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab', true);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab');
            placeCreature(makeGoby(), 'Seabed-Goby');
            placeCreature(makeGoby(), 'Seabed-Goby');
            placeCreature(makeGoby(), 'Seabed-Goby');
            placeCreature(makeGoby(), 'Seabed-Goby');
            placeCreature(makeStarfish(), 'Seabed-Starfish');
            placeCreature(makeStarfish(), 'Seabed-Starfish');
            placeCreature(makeStarfish(), 'Seabed-Starfish');
            // 広がった砂地にも生き物が点在するよう、遠景側の個体を追加。
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab');
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab');
            placeCreature(makeGoby(), 'Seabed-Goby');
            placeCreature(makeStarfish(), 'Seabed-Starfish');

            // 小型個体を追加し、同種でも大きさの違う群れにする。既存の大型個体は拡大しない。
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab', false, 0.62 + Math.random() * 0.16);
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab', false, 0.54 + Math.random() * 0.18);
            placeCreature(makeHermitCrab(), 'Seabed-HermitCrab', false, 0.68 + Math.random() * 0.12);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab', false, 0.58 + Math.random() * 0.18);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab', false, 0.66 + Math.random() * 0.14);
            placeCreature(makeShoreCrab(), 'Seabed-ShoreCrab', false, 0.54 + Math.random() * 0.16);
            placeCreature(makeGoby(), 'Seabed-Goby', false, 0.62 + Math.random() * 0.18);
            placeCreature(makeGoby(), 'Seabed-Goby', false, 0.54 + Math.random() * 0.20);
            placeCreature(makeGoby(), 'Seabed-Goby', false, 0.68 + Math.random() * 0.14);
            placeCreature(makeGoby(), 'Seabed-Goby', false, 0.58 + Math.random() * 0.16);
            placeCreature(makeStarfish(), 'Seabed-Starfish', false, 0.62 + Math.random() * 0.18);
            placeCreature(makeStarfish(), 'Seabed-Starfish', false, 0.54 + Math.random() * 0.18);
            placeCreature(makeStarfish(), 'Seabed-Starfish', false, 0.68 + Math.random() * 0.14);

            // 砂地全域に散らす石。生き物の位置を先に確保してから生成し、重なりを避ける。
            // 角張った岩片を主役にし、丸石は少数だけ混ぜる。
            {
                const groups = [];
                for (let geometryIndex = 0; geometryIndex < pebbleGeometries.length; geometryIndex++) {
                    for (let materialIndex = 0; materialIndex < pebbleMaterials.length; materialIndex++) {
                        groups.push({ geometry: pebbleGeometries[geometryIndex], material: pebbleMaterials[materialIndex], transforms: [] });
                    }
                }
                const dummy = new THREE.Object3D();
                for (let i = 0; i < 1200; i++) {
                    const roll = Math.random();
                    const geometryIndex = roll < 0.30 ? 0 : roll < 0.56 ? 1 : roll < 0.76 ? 2 : roll < 0.88 ? 3 : 4;
                    const materialIndex = Math.floor(Math.random() * pebbleMaterials.length);
                    const size = i % 13 === 0 ? 0.48 + Math.random() * 0.52
                        : i % 4 === 0 ? 0.28 + Math.random() * 0.34
                        : 0.14 + Math.random() * 0.26;
                    // 石の最大寸法と生き物の体格を考慮し、初期配置でも生き物と重ならない余白を取る。
                    const p = i < 150 ? randomNonLivingFloorPoint(3.2, 'rockside', i) : randomNonLivingFloorPoint(3.2);
                    const sx = 0.72 + Math.random() * 0.82;
                    const sz = 0.68 + Math.random() * 0.86;
                    const sy = 0.52 + Math.random() * 0.72;
                    // インスタンス化された石のXZ外接半径を保守的に登録し、移動中の体が角を抜けないようにする。
                    const obstacleRadius = size * Math.max(sx, sz) * 1.45 * 0.88 + 0.10;
                    const physics = window.DrifanSeabedPhysics;
                    if (physics) {
                        const cellSize = physics.cellSize;
                        const cellX = Math.floor(p[0] / cellSize);
                        const cellZ = Math.floor(p[2] / cellSize);
                        const key = cellX + ',' + cellZ;
                        if (!physics.staticGrid.has(key)) physics.staticGrid.set(key, []);
                        // 小石・中石は乗り越え可能。特大石だけを硬い障害物にする。
                        physics.staticGrid.get(key).push({
                            x: p[0], z: p[2], radius: obstacleRadius,
                            blocking: obstacleRadius >= 1.28
                        });
                        physics.obstacleCount++;
                    }
                    dummy.position.set(p[0], p[1] - 0.035 + size * sy * 0.75, p[2]);
                    dummy.scale.set(size * sx * 1.45, size * sy * 1.45, size * sz * 1.45);
                    dummy.rotation.set(
                        (Math.random() - 0.5) * 0.62,
                        Math.random() * Math.PI * 2,
                        (Math.random() - 0.5) * 0.62
                    );
                    dummy.updateMatrix();
                    groups[geometryIndex * pebbleMaterials.length + materialIndex].transforms.push(dummy.matrix.clone());
                }
                for (const group of groups) {
                    if (!group.transforms.length) continue;
                    const mesh = new THREE.InstancedMesh(group.geometry, group.material, group.transforms.length);
                    group.transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
                    mesh.instanceMatrix.needsUpdate = true;
                    mesh.name = 'SeabedPebbles-Instanced';
                    mesh.frustumCulled = true;
                    scene.add(mesh);
                }
            }

            // 貝殻：巻き貝と二枚貝を、石や平たい円盤に見えない立体形状へ再構成。
            // 二枚貝は扇形の輪郭・ふくらんだ殻面・厚い縁・放射肋を別々に作る。
            const createFanShellGeometry = (radius, depth, domeHeight) => {
                const radialSteps = 12, angleSteps = 24, positions = [], indices = [];
                const halfAngle = 1.12;
                for (let rIndex = 0; rIndex <= radialSteps; rIndex++) {
                    const r = rIndex / radialSteps;
                    for (let aIndex = 0; aIndex <= angleSteps; aIndex++) {
                        const a = -halfAngle + (aIndex / angleSteps) * halfAngle * 2;
                        const spread = Math.sin(a);
                        const x = spread * r * radius;
                        const z = -depth * 0.42 + Math.cos(a) * r * depth;
                        const y = domeHeight * Math.sin(r * Math.PI * 0.5) * (0.92 - Math.abs(a) / halfAngle * 0.20);
                        positions.push(x, y, z);
                    }
                }
                for (let r = 0; r < radialSteps; r++) {
                    for (let a = 0; a < angleSteps; a++) {
                        const a0 = r * (angleSteps + 1) + a;
                        const b0 = a0 + angleSteps + 1;
                        indices.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
                    }
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                geometry.setIndex(indices);
                geometry.computeVertexNormals();
                return geometry;
            };
            // 添付された拡大版ホタテGLBから取り出した共有メッシュ。
            // 頂点位置は8bit量子化、色は頂点カラーとして保持。小さな海底オブジェクト用に軽量化。
            const scallopMeshData = {
                Lower_shell: { count:188, faces:376, min:[-0.7297902,-0.0976339,-0.3408552], max:[0.7511418,0.0887148,0.5304493], data:"CKJfB59yC6SKAexkAPNsDfGYHT9GGEhXF09yHY9GFplZFZx1FqCPGqCoEfCaFfGmKSI/KChWJ0JzKkuQKlemKW4/J3VWJ5NzJ5uRJ56wKp/GK/LLPR8mOSg6OitVOSVzOTqRO1KrP1jGNmdbOHB0OYuROJ2vOZ/MPaPeMu3VUgYMSw0eShc4SiNWSitySieQSjuuSFPESGZ5SnSRSo6uSpzNSqPlSvHtXgAGWwkbWxI5WxpWWylzWySPWzWuXEvKX1ffW2mTW4SuW53MW53pYKv6U+n0bAgAbRwbbBw4bBpVbCJzbCyObCutbErKZVrebmSYbHqtbZrMbJ/pbZz9aOb3bfP/fSkGfTEafSc4fRxXfiBzfiuOfSStfkHMflXhfmKZfXGtfpTMfZvqfqT8jwgAjh0bjh04jhpWjyJzjyyOjiutj0rJlVvcjWSYjnmtj5rMj6HpjZ79j/P/nQAFoAkboBI5oBpWoChzoCSPoDWun0rLnFffoGqToIWuoZzMoJ3qm6r5qQYMsAwesRc5sSNWsCtysSiQsTuuslPDs2Z5sXSRsY6usZzNsKPlsPLuvh8mwic5wSxUwiVzwjqRwFGrvFbFxWdbw3B0wouRw52vwp/MvaXfyerW0iE/0ydW1EFz0kuQ0lem0m0/1HVW1JNz1JuR1J2w0J/G0PLM3jxF40hX5E9y3oxF5ZlY5Z515aCQ4aCo6u+a5/Km86Ff851y8KOK+uxk+/Bu7vCX/5tp//9pzLSX/8eukP/Hr5L/3NC//9zQvv/c0L7/yqZ8/8ajef/AnXX/5NfD/97Puf/Zx7D/yrKU/8Sqi//c0L7/3NC+/8ile//HpHv/yKR6/8SheP+9m3P/5NfD/+TXw//j1sP/3Mu1/865nv/Ao4H/3NC+/9e+n//VvZ7/0bWS/8imfv/Ho3r/xqJ5/7yacv/k18P/5NfD/+PWw//Zxq7/y7SZ/8ixlv/c0L7/28Gf/9e/nv/Xvp7/1b2e/9G1k//IpXz/xqJ5/8Kfdv/k18P/5NfD/+PWw//UwKb/xaqK/9zQvv/bwZ7/2sCe/9i/nv/Wvp7/1b2e/8yrhf/IpHr/xKF4/7yacv/k18P/49bD/9/Qu//LtZn/yLGW/9zQv//cwZ7/28Ge/9nAnv/Xvp7/1r2e/9K4l//HpHr/x6N6/7+cdP/k18P/5NfD/+DRu//Ntpn/vZ57/9zQv//c0L7/3MGe/9zBnv/awJ7/2L+f/9a9nv/Tupr/x6N6/8Wief+/nHT/5NfD/+TXw//j1sL/0b2j/8ixlv/cwZ7/28Ge/9nAnv/Xvp7/1r2e/9K4l//HpHr/x6N6/8Cddf/k18P/5NfD/+DRu//Otpr/v6B+/9zQvv/bwZ7/2sCe/9i/nv/Wvp7/1r2e/8yrhP/IpHr/xKF4/7yacv/k18P/49bD/97Ouf/MtZr/yLGW/9vBn//Yv57/176e/9W9nv/StpT/yKZ9/8aief/Cn3b/5NfD/+TXw//j1sP/1MCm/8Wqi//c0L7/176f/9W9nv/RtZP/yad//8ejev/Gonn/vZpz/+TXw//k18P/49bD/9nHrv/MtZr/yLGW/9zQvv/IpXv/x6R7/8ikev/EoHj/vZtz/+TXw//k18P/49bD/93Mtv/OuZ7/waSC/9zQvv/Kpnz/xqN5/8Gedf/k18P/39C7/9vKtf/KspT/xauM/9zQvv/c0L7/zbSX/8eukf/Hr5L/3NC//9zQvv/c0L7/uZZv/9zQvv9HV0hXWEhXZlhXZWY4RzlHSDlmZXVldHVIWElYWUlYZ1lYZmdIOjlISTpmdmdmdXY4OSp0g3V0goMqOStJWUpZWkpZZ1pnaForOSw5Oiw6STtJSjtnd2hndnd2dYR1g4QsOi06Oy1KWktaW0taaFtoaVt2hXd2hIUrLBxKSztoeGlod3iDkYSDkJEcLB07SzwsLR07PC13hXiEkYUdLR4tPC5bTEtbXExbaVxpalx4hYaFkZI8Sz1LTD1peWppeHktHx4tLh88PS54hnmGhZOFkpMdERAdHhEuPS95hoeRn5KRnp9MXE1cXU1cal1qa11MTT1qeWseHxEuIB8uLyA9TT5reXqGk4eSn5MRHxI9Pi+Hk5STn6AvPjB5h3qHiHqeqp8QEQYRBwafqqtNXU5dXk5da15rbF4SHxMfIBMgLyEvMCE+TT9NTj9remx6e2yHlYiHlJWToZSToKEREgefrKCfq6wSCAcwPjE+PzF6iXt6iIkSCwgSEwsTGAsgIRMxPzU/QzVOXlJscF57iX+JjX+UoZWhoKagr6agrK8LGAwTIRQhJhQwMSFOUlNSXlNeX1NecF9wcV9wbHFsbXGIlomIlZaVopqVoaKmr7CvrLAHCwoHCAsmGRQhJyYhIichMSI/TkBOT0BOU09fY1NfcWNse217fG2Vm5aVmpuaoqerr6yrrq+utK8KAQAKCwE1QzZDRDZDP0Q/QERPU0BtfHF7gHx7f4B/jYCNjoCvtayvtLULCAETGRgTFBkmJxkxNSJAU0RxfICJlo2aqJuap6ihp6KhpqemsaemsLEMGA0YGQ0ZJxoiNSeWm40LDAE1NidxcmONm46vtbABDAInNihTVERTY1RjZFRjcmRxgHKbnI6wtbZEVEWAgXI8PUE9QUxMUFxcUGBcYGpqYG55fXh5an0dFREjJB4eJB8uHzIuMjMuMy95fYeGh4uGi4qGipiGmJOSk5iSmJeRn6MVFhERFh4eFiMfJDIvMz09M0FMQVBQUWBgUWFgYVxgYW5uYW9qbn2HfYuXpJKSpJ+fpKNQQVFub30jFiQyJCUyJTNBQlFvfn2Ki5iXmKQWFyRBM0KLmZiYpaQzNEJ9fouLfoyjpK0VCRYWCQqkrq1RUmFhUmJhYm9vYnAXGCQkGCUlJjMzJjRCQ1FRQ1JvcH5+cH+LjJqLmpmYmaaYpqUWChekpa+kr64XCgs0NUJCNUN+f41+jYwXCxglGCaZmqalpq8YGSY0JjVSU2JiU2NiY3BwY3GMjZuMm5qap6YmJzVDRFJSRFNwcX9/cYAAAwEBAwQMDg8MDw0aGydTVVZTVlRxcnObqaioqaewsbOws7K1uLS0uLcnGyk2N0RTVFVVVFaOgI+bnakMAg4OAgVEN0ZURVZUVmRyZHNyc4CAc4GOj5yyubCwubYaJykaKRs2REY2RjdygXOxsLKxsrO1uru1u7gdEBUQBgkQCRUGBwoGCgkAAQQABAOjnpGtqp6jrZ6uq6qtrqo=" },
                Upper_shell_open: { count:225, faces:546, min:[-0.7053356,0.0706784,-0.3944663], max:[0.7511418,0.4691072,0.4527443], data:"CR5jACByBUVhAkd1Bk2OB3B9CHuOEyFZCiRnGD1GFEhaEUZzEleSD2CnGGhkE3F2E4SUFoCrGqupJx5AHiBLJkI+JEdVJFB1IF+MJWlhJHp1JIaTJIexJ5PKJaifJbGwKb7FPBImNRwyOTMjNkA7NUxUNFtvN3FdNYF3NYmSNpCyMZ3JOKudNryxN8HMThwJSRUdRyIuSDUeR0U6R1BWRWFrSmdHR3VXR4N3RouRR52uR7KURsOyR8TPR8TnTOnkWw4FWREZWSIsWDQdWUU5WFRWUWRnW2hGWHlXWIV0WY6SVp6sYKmEWLOTWcOyWMbMWc3oWe3UWfbiagAAawwYax0vaTEhakQ6alRVa2dHanpXaoZzapOTbKKoaKmAariTasGyasjNas3uatT+aOvXa/fpewEHewQZexkyey4ne0Q7e1JUe3lXe4Zze5WTe6Kle6l/e7qSe8Sye8fOe9Xre+/Re//mjQAAjAwYix0vjjEijUQ6jVVVjGdHjXpXjYZzjZOTi6Koj6iAjbiSjcGzjcjNjM3ujNT/jevXjPfpmw0EnhAZnSItnjQdnkU5nlRWpmRnnGhGnnlXnoV1no2SoZ6rnKiEnrSUncOyn8bMns3one7VnvfjqR0KrhUdsCMtrzUesEU6sFBWsWJrrWdHsHRXr4R3sYuRr56vr7KUsMSzsMPPr8Tnqebcq+vkuxImwhwyvTMkwUE7wUxVwlxuwHJdwYF3womSwZGxxZ7Iv6ucwbywv8HNubvi0B5B2SBL0UI+00dV01F1116L0mhh03p10oaT04exz5XM0qie0rGwzsDG5CBY7SRn3j1F40hZ5EZz5FeS6GCn32hk5HF244SU4YGq3auq7h5j9iBy8kZh9Ed18E2O8HB873uN/xt6/0Juw592/7uYcP/e0sD/zbid/7WTbf/c0L//3NC+/8ikev/Dn3b/5NfD/9zJsf/Do33/vJlx/7iVbv/j1sP/39PB/9vNu//CpoX/3NC//8mle//JpXv/4tS//9K4mP/IpHr/xaJ4/+PWw//j1sL/0bmc/7mXcP+4lW7/3tLA/9zQv//c0L7/y6Z7/8mlev/k18P/2cSo/9G0kf/Ho3r/5NfD/9vIrv/SuJf/wp92/7qXb//i1cL/39LA/8mxlf/m2ML/z66F/8mlev/k18L/2MGj/8ile//IpHr/5NfD/+TXw//YwqX/yqqD/8Wief/j1sP/3c24/8y0l/++oH3/3NC+/9/Kq//Rr4T/zah7/+XYwv/Yv5//yaV6/8ike//k18P/49XA/9W8nf/Jpn3/yKR6/+TXw//k18P/2sas/8mti/+3lG7/3dG//9zQv//dxaT/2LmS/8+pe//m2cL/28Ok/8qmev/l18P/4tO+/9S6mf/HpHr/yKR6/+TXw//k18P/2MKm/86ykf+5lm//uJVu/97RwP/c0L7/49G2/9q9mP/Qqnv/59nC/97Iqv/Lpnv/4tO9/9O4l//Ho3r/yKR7/+TXw//k18P/1r6h/8amgP+4lW//39LB/9zQv//dxaT/2LmS/8+pe//m2cL/28Ok/8qmev/l18P/4tO+/9S6mf/HpHr/yKR6/+TXw//k18P/2MKm/86ykf+5l2//uJVu/97RwP/c0L7/38qr/9Kvhf/NqHv/5djC/9i/n//JpXr/yKR7/+TXw//j1cD/1b2d/8ilfP/IpHr/5NfD/+TXw//Zxar/yayL/7eUbv/d0b//3NC//+bYwv/PrYX/yaV6/+TXwv/YwaP/yKV7/8ilev/k18P/5NfD/9jCpf/KqoP/xqJ5/+PWw//dzrn/zLOW/76gff/c0L//3NC+/8ume//JpXr/5NfD/9nEqf/QtJD/x6N6/+TXw//ax6z/0riX/8Ofdv+6l3D/4tXC/9/TwP/JsZX/tpRt/8mle//JpXv/4tS+/9K4l//IpHr/xqJ4/+PWw//j1sL/0bmc/7qXcP+4lW7/3tLA/9zQv//c0L7/yKR6/8Ofdv/k18P/3Mqy/8Oie/+8mXH/uJVu/+PWw//f08H/2827/8Onh//c0L//w592/7uYcP/e0sD/zLWa/7WTbf/c0L//3NC+/7mWb//c0L7/U2ZUZmdUZnhnZnd4U0FAU1RBeHeLd4qLVGdVZ2hVZ3loZ3h5VWhXaGpXaHl7QVRCVFVCaHtqeXiMeIuMVURCVVdEeY57eYyOjIuOV2pYamtYantre3xrQUIwi56MMEIxQkQxjJ+OjJ6fMUQzRFdFV1hFe498e46Pjp+hREUzjqKPjqGiMCIhMDEiM0U0WFtaWGtba21ba2xta3xtfH9tfH5/n56wnq+wMSQiMTMkoZ+yn7CyRUlIRVhJWFtJfJN/fI+Tj5KTMzQkobKiJDQlRUY0RUlGj5CTj6KQorKzNEY1Rjg1Rkk4kKaTkKKmoqOmW21cbW5cbX9uf4BuIiQTJBUTNDUlSVtKW1xKf5OAk5SAorSjorO0srDAsL7AJBYVJCUWJTUmssGzssDBFRYTNTgmSTk4SUo5k6aUpqeUo7amo7S2wL7BJjgoExYUJSYWXG5dbm9dboBvgIFvs8G0vr/BFiYXOCkoODkpbnJvprenpra3tMHCSlxLXF1LXW9gb3Jgb4FygYRygJSBlJWBFBYHSjo5Sks6S11OXWBOgZiEgZWYlKiVlKeowb/Pv8zPFgoHJigXtMK2KBsXKCkbtsa3tsLGFhcKFxsYKTkqOToqYHJhcnNhcoRzhIVzp7iop7e4wsPGwsHQwc/QChcLlaiYSz06S049Tk89TmBPYGFPhJmFhJiZmKiZqKuZCgsHFwwLFxgMOj08qKqrwtHDwtDRz8zQBwgABwsIKRwbKSocqLiqt8e4t8bHzM3QzNjNAAgBCAsBGBsMOjwqw9HG0M3bzdnbzdjZCwMBGxAMKjwuPD0uYXNic3Ric4Z0c4WGqriruLyruLm8xtHVKiscKi4rYWJPhZqGhZmauMe5xtbHxtXWDBANEBENEBsRGxwRHCsdPU8+T1A+T2JQmauaq6yax8i51dHW0dLWCwQDCwwE0NzR0NvcDA0EPT4uq72sq7y9uci80dzSZlNnZmd3U1RnZ3h3VFZnZ1ZpZ2l6Z3p4VEFDVENWeHqNeI2LVldpaVdqaWp6emp7i42KVkNEVkRXenuOeo6NQC8wQDBBQTAyQTJDjaCLi6Cei56Kip6dV1laV1pqalpsamx7e2x+e359MjNDQzNEjqGNjaGgREdXV0dae36Se5KOjpKRR0haREdIRDNIjpKhMiMkMiQzMzY3MzdIkqWhoaWkobKgoLKxWltsbFttbG1+fm1/SElaWklbfn+Skn+TMzQ3oaWiMyQlMyU0NCU3oaWzobOyNyUnNzhISDhJkpOmkqalpbWzW15tbV5wbXB/f3CCW0leW15fXl9wcF9xcHGCgnGDgoN/f4KTSUxegoOWgpaTpaa1JBUlNycoNyg4SUpNSU1MTE1eXk1floOXlpeTk5eUpra1FRYlSThNk5amJRYZJRknODtNlpemppeps7XEs8TBODk7pqmnGRonJxooOCg5X2BxcWBycXKDg3KEpqe2tbbFtcXEFQkKFQoWKCk5p7e2wc/AwM/OTU5fX05gg4SXl4SYOSksOSw7OzxNTTxOl5iql6qpp6m6p7q3wcTPFgoOFg4ZGQ4PGQ8aKBobtsbFxMXUxNTPz9TTLC07Oy08qaq7qbu6DgoPYE5hcnN1hIWYuru3CgsPGg8QGhAbKRseKR4sTjw9Tk9hc2F1c3WFmIWZmJmrmKuqt7rJt8nGxcbVxdXUz9TQLB4fLB8tT1FhYVFkYWR1hXWIhYiZmYiburvKusrJCgILz9Dbz9vaAgML0NTbCwMPLS48Tz1RZGV1iHWJmZurqqu7u6u81N3bDwMFGxAeLR8gLSAuUVJkZFJldWV2dXaJiImbq5utu7zLu8vKycrGxsnVDwUQEBEeHhEfPT4/PT9RUT9Sm4mcm5ytrZyura6rq66sycrV1crW1NXdBQYQHxESytfW1d7dBAUDBAYFBA0QBBAGERwfHB0fHSAfHSsuHS4gPlBSPlI/UGJlUGVSYmNlYnR2YnZldIaJdIl2hoeJhpqchpyJmqyumq6crL28rLyrvMjLyMrLyMfKx9bXx9fK0tXW0tze0t7V3N3e3Nvd2d/g2eDbQTAvQS9AMCEjMCMyISIjIiQjIhMVIhUkExQVFAcJFAkVBwoJBwACBwIKAAECAQMCnZ6Lip2Lsa+eoLGesbCvsbKwwL++zsy/wM6/zs/M2tjMz9rM2tnY2tvZ" },
                Hinge_ligament: { count:242, faces:315, min:[-0.248,-0.0380134,-0.3780134], max:[0.248,0.0080133,-0.3319867], data:"AICAAIBbAoA6BIAeB4AKCoAA9YAA+IAK+4Ae/YA6/4Bb/4CAAIlcApI8BJkhB54OCqAE9aAE+J4O+5kh/ZI8/4lcAJJgAqJDBLArB7oaCr8R9b8R+Loa+7Ar/aJD/5JgAJlmArFOBMQ7B9ItCtol9dol+NIt+8Q7/bFO/5lmAJ9tArxdBNRPB+VFCu5A9e5A+OVF+9RP/bxd/59tAKN2AsNtBN5mB/FhCvtf9ftf+PFh+95m/cNt/6N2AKSAAsWABOGAB/WACv+A9f+A+PWA++GA/cWA/6SAAKOJAsOSBN6ZB/GeCvug9fug+PGe+96Z/cOS/6OJAJ+SAryiBNSwB+W6Cu6/9e6/+OW6+9Sw/byi/5+SAJmZArGxBMTEB9LSCtra9dra+NLS+8TE/bGx/5mZAJKfAqK8BLDUB7rlCr/u9b/u+Lrl+7DU/aK8/5KfAImjApLDBJneB57xCqD79aD7+J7x+5ne/ZLD/4mjAICkAoDFBIDhB4D1CoD/9YD/+ID1+4Dh/YDF/4CkAHajAm3DBGbeB2HxCl/79V/7+GHx+2be/W3D/3ajAG2fAl28BE/UB0XlCkDu9UDu+EXl+0/U/V28/22fAGaZAk6xBDvEBy3SCiXa9SXa+C3S+zvE/U6x/2aZAGCSAkOiBCuwBxq6ChG/9RG/+Bq6+yuw/UOi/2CSAFyJAjySBCGZBw6eCgSg9QSg+A6e+yGZ/TyS/1yJAFuAAjqABB6ABwqACgCA9QCA+AqA+x6A/TqA/1uAAFx2AjxtBCFmBw5hCgRf9QRf+A5h+yFm/Txt/1x2AGBtAkNdBCtPBxpFChFA9RFA+BpF+ytP/UNd/2BtAGZmAk5OBDs7By0tCiUl9SUl+C0t+zs7/U5O/2ZmAG1gAl1DBE8rB0UaCkAR9UAR+EUa+08r/V1D/21gAHZcAm08BGYhB2EOCl8E9V8E+GEO+2Yh/W08/3ZclG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf+Ub03/lG9N/5RvTf8BAAwBDAICDA0CDQMDDQ4DDgQEDg8EDwUFDxAFEAYGEBEGEQcHERIHEggIEhMIEwkJExQJFAoKFBUKFQsMABYMFg0NFhcNFw4OFxgOGA8PGBkPGRAQGRoQGhERGhsRGxISGxwSHBMTHB0THRQUHR4UHhUVHh8VHwsWACAWIBcXICEXIRgYISIYIhkZIiMZIxoaIyQaJBsbJCUbJRwcJSYcJh0dJicdJx4eJygeKB8fKCkfKQsgACogKiEhKishKyIiKywiLCMjLC0jLSQkLS4kLiUlLi8lLyYmLzAmMCcnMDEnMSgoMTIoMikpMjMpMwsqADQqNCsrNDUrNSwsNTYsNi0tNjctNy4uNzguOC8vODkvOTAwOTowOjExOjsxOzIyOzwyPDMzPD0zPDs7REU7RTw8RUY8Rj09Rkc9Rws+AEg+SD8/SEk/SUBASUpASkFBSktBS0JCS0xCTENDTE1DTURETU5ETkVFTk9FT0ZGT1BGUEdHUFFHUQtIAFJIUklJUlNJU0pKU1RKVEtLVFVLVUxMVVZMVk1NVldNV05OV1hOWE9PWFlPWVBQWVpQWlFRWltRWwtSAFxSXFNTXF1TXVRUXV5UXlVVXl9VX1ZWX2BWYFdXYGFXYVhYYWJYYllZYmNZY1paY2RaZFtbZGVbZQtcAGZcZl1dZmddZ15eZ2heaF9faGlfaWBgaWpgamFhamtha2Jia2xibGNjbG1jbWRkbW5kbmVlbm9lbwtmAHBmcGdncHFncWhocXJocmlpcnNpc2pqc3RqdWxsdXZsdm1tdndtd25ud3hueG9veHlveQtwAHpwenFxentxe3Jye3xyfHNzfH1zfXR0fX50fnV1fn91f3Z2f4B2gHd3gIF3gXh4gYJ4gnl5goN5gwt6AIR6hHt7hIV7hXx8hYZ8hn19hod9h35+h4h+iH9/iIl/iYCAiYqAioGBiouBi4KCi4yCjIODjI2DjQuEAI6EjoWFjo+Fj4aGj5CGkIeHkJGHkYiIkZKIkomJkpOJk4qKk5SKlIuLlJWLlYyMlZaMlo2NlpeNlwuOAJiOmI+PmJmPmZCQmZqQmpGRmpuRm5KSm5ySnJOTnJ2TnZSUnZ6UnpWVnp+Vn5aWn6CWoJeXoKGXoQuYAKKYopmZoqOZo5qao6SapJubpKWbpZycpaacpp2dpqedp56ep6ieqJ+fqKmfqaCgqaqgqqGhqquhqwuiAKyirKOjrK2jraSkra6krqWlr6amr7CmsKensLGnsaiosbKosqmpsrOps6qqs7SqtKurtLWrtQusALastq2ttrett66ut7iuuK+vuLmvubCwubqwurGxuruxu7Kyu7yyvLOzvL2zvbS0vb60vrW1vr+1vwu2AMC2wLe3wMG3wbi4wcK4wrm5wsO5w7q6w8S6xLu7xMW7xby8xca8xr29xse9x76+x8i+yL+/yMm/yQvAAMrAysHBysvBy8LCy8zCzMPDzM3DzcTEzc7EzsXFzs/Fz8bGz9DG0MfH0NHH0cjI0dLI0snJ0tPJ0wvKANTK1MvL1NXL1czM1dbM1s3N1tfN187O19jO2M/P2NnP2dDQ2drQ2tHR2tvR29LS29zS3NPT3N3T3QvUAN7U3tXV3t/V39bW3+DW4NfX4OHX4djY4eLY4tnZ4uPZ49ra4+Ta5Nvb5OXb5dzc5ebc5t3d5ufd5wveAOje6N/f6Onf6eDg6erg6uHh6uvh6+Li6+zi7OPj7O3j7eTk7e7k7uXl7u/l7+bm7/Dm8Ofn8PHn8QvoAAHoAenpAQLpAurqAgPqA+vrAwTrBOzsBAXsBe3tBQbtBu7uBgfuB+/vBwjvCPDwCAnwCfHxCQrxCgs=" }
            };
            // 共有されたホタテ元メッシュを基準データとして保持する。
            // 元データは8bit量子化されているため、読み込み時に検証し、表面を1段階だけLoop細分化する。
            // 1段階に抑えることで、輪郭の滑らかさとモバイル端末での描画負荷を両立する。
            function subdivideScallopSurface(sourceGeometry) {
                const sourcePosition = sourceGeometry.getAttribute('position');
                const sourceColor = sourceGeometry.getAttribute('color');
                const sourceIndex = sourceGeometry.index;
                if (!sourcePosition || !sourceColor || !sourceIndex || sourceIndex.count % 3 !== 0) {
                    throw new Error('Invalid scallop source geometry.');
                }

                const oldPositions = [];
                const oldColors = [];
                for (let i = 0; i < sourcePosition.count; i++) {
                    oldPositions.push([
                        sourcePosition.getX(i), sourcePosition.getY(i), sourcePosition.getZ(i)
                    ]);
                    oldColors.push([
                        sourceColor.getX(i), sourceColor.getY(i),
                        sourceColor.getZ(i), sourceColor.itemSize > 3 ? sourceColor.getW(i) : 1
                    ]);
                }
                const oldIndices = Array.from(sourceIndex.array);
                const neighbors = Array.from({ length: oldPositions.length }, () => new Set());
                const edges = new Map();
                const edgeKey = (a, b) => a < b ? a + ':' + b : b + ':' + a;

                const registerEdge = (a, b, opposite) => {
                    const key = edgeKey(a, b);
                    let edge = edges.get(key);
                    if (!edge) {
                        edge = { a: Math.min(a, b), b: Math.max(a, b), opposites: [], newIndex: -1 };
                        edges.set(key, edge);
                    }
                    edge.opposites.push(opposite);
                    neighbors[a].add(b);
                    neighbors[b].add(a);
                };

                for (let i = 0; i < oldIndices.length; i += 3) {
                    const a = oldIndices[i], b = oldIndices[i + 1], c = oldIndices[i + 2];
                    registerEdge(a, b, c);
                    registerEdge(b, c, a);
                    registerEdge(c, a, b);
                }

                const nextPositions = oldPositions.map((point, index) => {
                    const adjacent = Array.from(neighbors[index]);
                    const boundary = adjacent.filter(other => {
                        const edge = edges.get(edgeKey(index, other));
                        return edge && edge.opposites.length === 1;
                    });
                    if (boundary.length === 2) {
                        const p0 = oldPositions[boundary[0]];
                        const p1 = oldPositions[boundary[1]];
                        return [
                            point[0] * 0.75 + (p0[0] + p1[0]) * 0.125,
                            point[1] * 0.75 + (p0[1] + p1[1]) * 0.125,
                            point[2] * 0.75 + (p0[2] + p1[2]) * 0.125
                        ];
                    }
                    const valence = adjacent.length;
                    if (valence < 3 || boundary.length > 0) return point.slice();
                    const beta = valence === 3 ? 3 / 16 : 3 / (8 * valence);
                    const sum = [0, 0, 0];
                    for (const other of adjacent) {
                        const p = oldPositions[other];
                        sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2];
                    }
                    const ownWeight = 1 - valence * beta;
                    return [
                        point[0] * ownWeight + sum[0] * beta,
                        point[1] * ownWeight + sum[1] * beta,
                        point[2] * ownWeight + sum[2] * beta
                    ];
                });

                let nextIndex = oldPositions.length;
                for (const edge of edges.values()) edge.newIndex = nextIndex++;
                const nextColors = oldColors.map(color => color.slice());
                for (const edge of edges.values()) {
                    const a = oldPositions[edge.a], b = oldPositions[edge.b];
                    const opposites = edge.opposites;
                    let p;
                    if (opposites.length >= 2) {
                        const c = oldPositions[opposites[0]], d = oldPositions[opposites[1]];
                        p = [
                            (a[0] + b[0]) * 0.375 + (c[0] + d[0]) * 0.125,
                            (a[1] + b[1]) * 0.375 + (c[1] + d[1]) * 0.125,
                            (a[2] + b[2]) * 0.375 + (c[2] + d[2]) * 0.125
                        ];
                    } else {
                        p = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
                    }
                    nextPositions.push(p);
                    const ca = oldColors[edge.a], cb = oldColors[edge.b];
                    nextColors.push(ca.map((value, channel) => (value + cb[channel]) * 0.5));
                }

                const nextIndices = [];
                for (let i = 0; i < oldIndices.length; i += 3) {
                    const a = oldIndices[i], b = oldIndices[i + 1], c = oldIndices[i + 2];
                    const ab = edges.get(edgeKey(a, b)).newIndex;
                    const bc = edges.get(edgeKey(b, c)).newIndex;
                    const ca = edges.get(edgeKey(c, a)).newIndex;
                    nextIndices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
                }

                const refined = new THREE.BufferGeometry();
                refined.setAttribute('position', new THREE.Float32BufferAttribute(nextPositions.flat(), 3));
                refined.setAttribute('color', new THREE.Float32BufferAttribute(nextColors.flat(), 4));
                refined.setIndex(nextIndices);
                refined.computeVertexNormals();
                refined.normalizeNormals();
                refined.computeBoundingSphere();
                refined.userData.sourceVertexCount = sourcePosition.count;
                refined.userData.sourceTriangleCount = sourceIndex.count / 3;
                refined.userData.subdivisionLevel = 1;
                sourceGeometry.dispose();
                return refined;
            }

            function buildScallopGeometry(part) {
                const info = scallopMeshData[part];
                if (!info || !info.data || !Number.isInteger(info.count) || !Number.isInteger(info.faces)) {
                    throw new Error('Missing scallop source mesh: ' + part);
                }
                const bytes = Uint8Array.from(atob(info.data), char => char.charCodeAt(0));
                const positionBytes = info.count * 3;
                const colorBytes = info.count * 4;
                const indexBytes = info.faces * 3;
                if (bytes.length !== positionBytes + colorBytes + indexBytes) {
                    throw new Error('Scallop source data length mismatch: ' + part);
                }

                const positions = new Float32Array(info.count * 3);
                let offset = 0;
                for (let i = 0; i < info.count; i++) {
                    for (let axis = 0; axis < 3; axis++) {
                        positions[i * 3 + axis] = info.min[axis] +
                            (bytes[offset++] / 255) * (info.max[axis] - info.min[axis]);
                    }
                }
                const colors = new Float32Array(info.count * 4);
                for (let i = 0; i < colors.length; i++) colors[i] = bytes[offset++] / 255;
                const indices = bytes.slice(offset, offset + indexBytes);
                for (let i = 0; i < indices.length; i++) {
                    if (indices[i] >= info.count) throw new Error('Scallop source index out of range: ' + part);
                }

                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
                geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
                geometry.setIndex(new THREE.BufferAttribute(indices, 1));
                geometry.computeVertexNormals();
                return subdivideScallopSurface(geometry);
            }
            const bivalveLowerGeometry = buildScallopGeometry('Lower_shell');
            const bivalveUpperGeometry = buildScallopGeometry('Upper_shell_open');
            const bivalveHingeGeometry = buildScallopGeometry('Hinge_ligament');
            const bivalveShellMaterial = new THREE.MeshStandardMaterial({
                color: 0xf0e5d3,
                vertexColors: true,
                roughness: 0.94,
                metalness: 0.0,
                flatShading: false,
                side: THREE.DoubleSide
            });
            // 蝶番は透明面として別描画せず、不透明な材質で殻との奥行き関係を安定させる。
            const bivalveHingeMaterial = new THREE.MeshStandardMaterial({
                color: 0xe0cfb5,
                vertexColors: true,
                roughness: 0.96,
                metalness: 0.0,
                flatShading: false,
                side: THREE.DoubleSide,
                transparent: false,
                opacity: 1,
                depthWrite: true
            });
            const bivalveHingeCoreGeometry = new THREE.SphereGeometry(1, 16, 12);
            const bivalveHingeCoreMaterial = new THREE.MeshStandardMaterial({
                color: 0x806b57,
                roughness: 0.93,
                metalness: 0.0
            });
            for (let i = 0; i < 210; i++) {
                const shell = new THREE.Group();
                const p = i < 48 ? randomNonLivingFloorPoint(2.1, 'rockside', i) : randomNonLivingFloorPoint();
                const size = 0.22 + Math.random() * 0.20;
                const shellTone = shellMat[i % shellMat.length];
                if (i % 2 === 0) {
                    // 巻き貝：胴体から螺塔へ自然につながる、丸みのある低い巻き形状。
                    const body = addEllipsoid(shell, sphereGeo, shellTone,
                        [0, size * 0.30, 0], [size * 0.82, size * 0.64, size * 1.05]);
                    body.material = shellTone;
                    const whorl = addEllipsoid(shell, sphereGeo, shellMat[(i + 1) % shellMat.length],
                        [0, size * 0.64, size * 0.42], [size * 0.48, size * 0.48, size * 0.56]);
                    const tip = new THREE.Mesh(new THREE.ConeGeometry(size * 0.31, size * 0.66, 10), shellMat[(i + 2) % shellMat.length]);
                    tip.position.set(0, size * 0.83, size * 0.78);
                    tip.rotation.x = Math.PI * 0.5;
                    shell.add(tip);
                    const aperture = new THREE.Mesh(new THREE.TorusGeometry(size * 0.25, size * 0.035, 6, 16), creatureMats.shellDark);
                    aperture.position.set(0, size * 0.23, -size * 0.78);
                    aperture.rotation.x = Math.PI * 0.5;
                    shell.add(aperture);
                    // 成長線を胴の表面に沿わせ、単なる球の集合に見せない。
                    for (let ring = 0; ring < 3; ring++) {
                        const r = size * (0.48 + ring * 0.13);
                        const curve = new THREE.EllipseCurve(0, 0, r * 0.78, r, 0.18, Math.PI * 1.82, false, 0);
                        const points = curve.getPoints(24).map(v => new THREE.Vector3(v.x, size * 0.30 + Math.sqrt(Math.max(0, r*r-v.x*v.x-v.y*v.y))*0.42, v.y));
                        shell.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, size * 0.012, 4, false), creatureMats.shellLight));
                    }
                } else {
                    // 元モデルの上下殻・蝶番を同じ座標系で保持し、同一スケールで配置する。
                    const lower = new THREE.Mesh(bivalveLowerGeometry, bivalveShellMaterial);
                    const upper = new THREE.Mesh(bivalveUpperGeometry, bivalveShellMaterial);
                    const hinge = new THREE.Mesh(bivalveHingeGeometry, bivalveHingeMaterial);
                    lower.scale.setScalar(size);
                    upper.scale.setScalar(size);
                    hinge.scale.setScalar(size);
                    lower.name = 'Scallop-Lower-Valve';
                    upper.name = 'Scallop-Upper-Valve';
                    hinge.name = 'Scallop-Original-Hinge-Ligament';
                    // 小さな点に見えていた根元を、殻の幅に対して自然な楕円状の蝶番芯で補強。
                    const hingeCore = new THREE.Mesh(bivalveHingeCoreGeometry, bivalveHingeCoreMaterial);
                    hingeCore.position.set(0, -0.014, -0.355);
                    hingeCore.scale.set(0.105, 0.060, 0.068);
                    hingeCore.name = 'Scallop-Hinge-Core';
                    shell.add(lower, upper, hinge, hingeCore);
                }

                // 個体ごとの向きは残しつつ、砂面の傾斜を有限差分で求めて殻の基準面を合わせる。
                shell.rotation.set(
                    (Math.random() - 0.5) * 0.14,
                    Math.random() * Math.PI * 2,
                    (Math.random() - 0.5) * 0.14
                );
                shell.scale.setScalar(1.35);
                const slopeStep = 0.45;
                const slopeX = (sandSurfaceYAt(p[0] + slopeStep, p[2]) - sandSurfaceYAt(p[0] - slopeStep, p[2])) / (2 * slopeStep);
                const slopeZ = (sandSurfaceYAt(p[0], p[2] + slopeStep) - sandSurfaceYAt(p[0], p[2] - slopeStep)) / (2 * slopeStep);
                const terrainNormal = new THREE.Vector3(-slopeX, 1, -slopeZ).normalize();
                const terrainAlignment = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), terrainNormal);
                const yaw = new THREE.Quaternion().setFromAxisAngle(terrainNormal, shell.rotation.y);
                shell.quaternion.copy(yaw.multiply(terrainAlignment));

                // 下殻の最下部だけでなく、接地縁の複数頂点を砂面と照合し、斜面への食い込みを抑える。
                shell.position.set(p[0], 0, p[2]);
                shell.updateMatrixWorld(true);
                const lowerMesh = shell.getObjectByName('Scallop-Lower-Valve');
                let requiredGroundY = -Infinity;
                if (lowerMesh && lowerMesh.geometry && lowerMesh.geometry.attributes.position) {
                    const lowerPositions = lowerMesh.geometry.attributes.position;
                    const worldVertex = new THREE.Vector3();
                    const worldVertices = [];
                    let lowestY = Infinity;
                    for (let v = 0; v < lowerPositions.count; v++) {
                        worldVertex.fromBufferAttribute(lowerPositions, v);
                        lowerMesh.localToWorld(worldVertex);
                        worldVertices.push(worldVertex.clone());
                        if (worldVertex.y < lowestY) lowestY = worldVertex.y;
                    }
                    const contactBand = Math.max(0.018, size * 1.35 * 0.12);
                    for (const vertex of worldVertices) {
                        if (vertex.y > lowestY + contactBand) continue;
                        requiredGroundY = Math.max(requiredGroundY, sandSurfaceYAt(vertex.x, vertex.z) - vertex.y);
                    }
                }
                if (!Number.isFinite(requiredGroundY)) {
                    shell.updateMatrixWorld(true);
                    const fallbackBounds = new THREE.Box3().setFromObject(shell);
                    requiredGroundY = p[1] - fallbackBounds.min.y;
                }
                shell.position.y = requiredGroundY + 0.006;
                shell.updateMatrixWorld(true);
                shell.name = i % 2 === 0 ? 'Seabed-SpiralShell' : 'Seabed-BivalveShell';
                scene.add(shell);
            }

            // 海藻群落：形態を3系統に分け、同じ「葉の束」の繰り返しにしない。
            // 1) 砂面に寝そべる帯状の葉、2) 低く横へ伸びる長葉、3) 広く密生する短い芝状群落。
            const seaweedPalette = [
                mat(0x355d4b, 0.94), mat(0x4b7358, 0.92),
                mat(0x6c8060, 0.93), mat(0x8a9168, 0.94),
                mat(0x294f47, 0.96)
            ];
            // 芝状・中間型用の共通リボン形状。長さと幅はインスタンス行列で個別に保持する。
            const instancedLeafGeometry = (() => {
                const segments = 12, positions = [], indices = [];
                for (let row = 0; row <= segments; row++) {
                    const t = row / segments;
                    const taper = Math.pow(1 - t, 0.72);
                    const localWidth = 0.5 * (0.18 + 0.82 * Math.sin(Math.PI * (0.08 + t * 0.84))) * (0.72 + 0.28 * taper);
                    for (let col = 0; col <= 2; col++) positions.push((col / 2 - 0.5) * localWidth, t, 0);
                }
                for (let row = 0; row < segments; row++) {
                    for (let col = 0; col < 2; col++) {
                        const a = row * 3 + col, b = a + 3;
                        indices.push(a, b, a + 1, b, b + 1, a + 1);
                    }
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                geometry.setIndex(indices);
                geometry.computeVertexNormals();
                return geometry;
            })();
            const seaweedInstanceBatches = new Map();
            const seaweedStaticBatches = new Map();
            function makeRibbonLeaf(length, width, phase, amplitude, horizontal = false, materialIndex = 0) {
                const leaf = new THREE.Mesh(instancedLeafGeometry, seaweedPalette[materialIndex % seaweedPalette.length]);
                leaf.material.side = THREE.DoubleSide;
                leaf.material.vertexColors = false;
                if (horizontal) {
                    leaf.rotation.y = Math.random() * Math.PI * 2;
                    leaf.rotation.x = -Math.PI / 2;
                    leaf.position.y = 0.018;
                } else {
                    leaf.position.y = 0.025;
                    leaf.rotation.z = (Math.random() - 0.5) * 0.24;
                }
                leaf.scale.set(width / 0.5, length, 1);
                leaf.userData.ribbon = {
                    phase, amplitude, horizontal,
                    frequency: 0.42 + Math.random() * 0.34,
                    drift: 0.35 + Math.random() * 0.5,
                    materialIndex: materialIndex % seaweedPalette.length
                };
                return leaf;
            }

            // 芝状群落は短い葉を密に、横流れ型は砂面を這う長い帯を少数だけ配置。
            for (let patch = 0; patch < 145; patch++) {
                const p = patch < 38 ? randomNonLivingFloorPoint(2.8, 'rockside', patch) : randomNonLivingFloorPoint(2.8);
                const clump = new THREE.Group();
                const typeRoll = patch % 7;
                let type;
                if (typeRoll === 0) type = 'runner';       // 地面に沿って寝そべる長い葉
                else if (typeRoll === 1) type = 'long';    // 低く横へ伸びる長葉
                else if (typeRoll <= 5) type = 'turf';     // 広く密生する短い芝状の群生地
                else type = 'mixed';                       // 中くらいの葉を混ぜる

                if (type === 'runner') {
                    const count = 5 + Math.floor(Math.random() * 4);
                    for (let i = 0; i < count; i++) {
                        const length = 7.0 + Math.random() * 5.8;
                        const width = 0.24 + Math.random() * 0.30;
                        const leaf = makeRibbonLeaf(length, width, Math.random() * 6.28, 0.025 + Math.random() * 0.025, true, patch + i);
                        leaf.position.x = (Math.random() - 0.5) * 0.65;
                        leaf.position.z = (Math.random() - 0.5) * 0.9;
                        leaf.rotation.z = (Math.random() - 0.5) * 0.035;
                        clump.add(leaf);
                    }
                } else if (type === 'long') {
                    const count = 6 + Math.floor(Math.random() * 4);
                    for (let i = 0; i < count; i++) {
                        const leaf = makeRibbonLeaf(4.0 + Math.random() * 3.5, 0.20 + Math.random() * 0.24,
                            Math.random() * 6.28, 0.035 + Math.random() * 0.035, true, patch + i);
                        leaf.rotation.z += (Math.random() - 0.5) * 0.035;
                        clump.add(leaf);
                    }
                } else {
                    const count = type === 'turf' ? 26 + Math.floor(Math.random() * 13) : 10 + Math.floor(Math.random() * 6);
                    for (let i = 0; i < count; i++) {
                        const angle = Math.random() * Math.PI * 2;
                        const radius = type === 'turf' ? Math.random() * 4.6 : Math.random() * 1.0;
                        const leaf = makeRibbonLeaf(
                            type === 'turf' ? 0.30 + Math.random() * 0.90 : 1.15 + Math.random() * 1.9,
                            type === 'turf' ? 0.085 + Math.random() * 0.12 : 0.14 + Math.random() * 0.19,
                            Math.random() * 6.28,
                            type === 'turf' ? 0.045 + Math.random() * 0.09 : 0.18 + Math.random() * 0.24,
                            false, patch + i
                        );
                        leaf.position.x = Math.cos(angle) * radius;
                        leaf.position.z = Math.sin(angle) * radius;
                        leaf.rotation.z = (Math.random() - 0.5) * (type === 'turf' ? 0.8 : 0.45);
                        clump.add(leaf);
                    }
                }
                clump.position.set(p[0], p[1], p[2]);
                clump.rotation.y = Math.random() * Math.PI * 2;
                clump.name = 'Seabed-Seagrass-' + type;
                clump.userData.motionKind = 'seaweed';
                clump.userData.motionPhase = Math.random() * Math.PI * 2;
                clump.userData.seaweedType = type;

                // 全形態を材質ごとに集約する。芝状・中間型は個体別シェーダー属性を持ち、
                // runner・long は元の横たわる姿勢を行列に焼き込んだ静的インスタンスとして保持。
                clump.updateMatrix();
                for (const leaf of clump.children) {
                    const ribbon = leaf.userData.ribbon;
                    if (!ribbon) continue;
                    leaf.updateMatrix();
                    const worldMatrix = new THREE.Matrix4().multiplyMatrices(clump.matrix, leaf.matrix);
                    if (type === 'turf' || type === 'mixed') {
                        const key = String(ribbon.materialIndex);
                        if (!seaweedInstanceBatches.has(key)) {
                            seaweedInstanceBatches.set(key, {
                                materialIndex: ribbon.materialIndex, matrices: [], phases: [],
                                amplitudes: [], frequencies: []
                            });
                        }
                        const batch = seaweedInstanceBatches.get(key);
                        batch.matrices.push(worldMatrix.clone());
                        batch.phases.push(ribbon.phase);
                        batch.amplitudes.push(ribbon.amplitude);
                        batch.frequencies.push(ribbon.frequency);
                    } else {
                        const key = String(ribbon.materialIndex);
                        if (!seaweedStaticBatches.has(key)) {
                            seaweedStaticBatches.set(key, { materialIndex: ribbon.materialIndex, matrices: [] });
                        }
                        seaweedStaticBatches.get(key).matrices.push(worldMatrix.clone());
                    }
                }
            }

            // 動く芝状・中間型は材質ごとに1バッチ。位相・振幅・周波数は個体ごとに保持。
            for (const batch of seaweedInstanceBatches.values()) {
                const geometry = instancedLeafGeometry.clone();
                const count = batch.matrices.length;
                geometry.setAttribute('aSeaweedPhase', new THREE.InstancedBufferAttribute(new Float32Array(batch.phases), 1));
                geometry.setAttribute('aSeaweedAmplitude', new THREE.InstancedBufferAttribute(new Float32Array(batch.amplitudes), 1));
                geometry.setAttribute('aSeaweedFrequency', new THREE.InstancedBufferAttribute(new Float32Array(batch.frequencies), 1));
                const material = seaweedPalette[batch.materialIndex].clone();
                material.side = THREE.DoubleSide;
                material.onBeforeCompile = (shader) => {
                    shader.uniforms.uSeaweedTime = { value: 0 };
                    shader.vertexShader = shader.vertexShader
                        .replace('#include <common>', `#include <common>
                            attribute float aSeaweedPhase;
                            attribute float aSeaweedAmplitude;
                            attribute float aSeaweedFrequency;
                            uniform float uSeaweedTime;
                        `)
                        .replace('#include <begin_vertex>', `#include <begin_vertex>
                            float seaweedT = clamp(position.y, 0.0, 1.0);
                            float seaweedBend = pow(seaweedT, 1.45) * aSeaweedAmplitude;
                            float seaweedWave = sin(uSeaweedTime * aSeaweedFrequency + aSeaweedPhase + seaweedT * 3.4);
                            float seaweedWave2 = sin(uSeaweedTime * (aSeaweedFrequency * 0.63) + aSeaweedPhase * 1.7 + seaweedT * 5.1);
                            transformed.x += seaweedWave * seaweedBend * 0.48;
                            transformed.z += (seaweedWave * 0.72 + seaweedWave2 * 0.28) * seaweedBend;
                        `);
                    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
                        // Analytic normal correction for the same GPU deformation used above.
                        float seaweedTn = clamp(position.y, 0.0, 1.0);
                        float seaweedPow = pow(max(seaweedTn, 0.0001), 0.45);
                        float seaweedSin1 = sin(uSeaweedTime * aSeaweedFrequency + aSeaweedPhase + seaweedTn * 3.4);
                        float seaweedCos1 = cos(uSeaweedTime * aSeaweedFrequency + aSeaweedPhase + seaweedTn * 3.4);
                        float seaweedSin2 = sin(uSeaweedTime * (aSeaweedFrequency * 0.63) + aSeaweedPhase * 1.7 + seaweedTn * 5.1);
                        float seaweedCos2 = cos(uSeaweedTime * (aSeaweedFrequency * 0.63) + aSeaweedPhase * 1.7 + seaweedTn * 5.1);
                        float seaweedDerivative = aSeaweedAmplitude * (
                            0.72 * (1.45 * seaweedPow * seaweedSin1 + seaweedTn * seaweedPow * 3.4 * seaweedCos1)
                            + 0.28 * (1.45 * seaweedPow * seaweedSin2 + seaweedTn * seaweedPow * 5.1 * seaweedCos2)
                        );
                        objectNormal.y -= seaweedDerivative;
                    `);
                    material.userData.seaweedShader = shader;
                };
                material.customProgramCacheKey = () => 'drifantheck-instanced-seaweed-v2-analytic-normal';
                const fallbackMaterial = seaweedPalette[batch.materialIndex].clone();
                fallbackMaterial.side = THREE.DoubleSide;
                const mesh = new THREE.InstancedMesh(geometry, material, count);
                mesh.name = 'Seabed-Seagrass-Instanced-' + batch.type + '-' + batch.materialIndex;
                mesh.frustumCulled = false;
                for (let i = 0; i < count; i++) mesh.setMatrixAt(i, batch.matrices[i]);
                mesh.instanceMatrix.needsUpdate = true;
                mesh.userData.seaweedInstanced = true;
                mesh.userData.seaweedType = 'turf-mixed';
                mesh.userData.seaweedFallbackMaterial = fallbackMaterial;
                mesh.userData.instanceCount = count;
                scene.add(mesh);
                seabedAnimatedObjects.push(mesh);
            }

            // 横たわる長葉・帯状葉も材質ごとに静的InstancedMeshへ統合。
            // 各葉の位置・回転・長さ・幅は既存の個別行列をそのまま使い、横向きの姿を維持する。
            for (const batch of seaweedStaticBatches.values()) {
                const mesh = new THREE.InstancedMesh(
                    instancedLeafGeometry,
                    seaweedPalette[batch.materialIndex],
                    batch.matrices.length
                );
                mesh.name = 'Seabed-Seagrass-Static-' + batch.materialIndex;
                mesh.frustumCulled = false;
                for (let i = 0; i < batch.matrices.length; i++) mesh.setMatrixAt(i, batch.matrices[i]);
                mesh.instanceMatrix.needsUpdate = true;
                mesh.userData.seaweedStaticInstanced = true;
                mesh.userData.instanceCount = batch.matrices.length;
                scene.add(mesh);
            }

            // If the custom seaweed vertex shader fails to compile, keep the InstancedMesh visible
            // with its standard material. Sway is sacrificed, but the seagrass never disappears.
            if (renderer && renderer.debug && !renderer.debug.seaweedFallbackHookInstalled) {
                const previousShaderErrorHandler = renderer.debug.onShaderError;
                renderer.debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
                    if (typeof previousShaderErrorHandler === 'function') {
                        try { previousShaderErrorHandler(gl, program, vertexShader, fragmentShader); } catch (error) {
                            console.warn('DrifanTheck: previous shader error handler failed.', error);
                        }
                    }
                    const vertexSource = vertexShader ? (gl.getShaderSource(vertexShader) || '') : '';
                    const fragmentSource = fragmentShader ? (gl.getShaderSource(fragmentShader) || '') : '';
                    if (!vertexSource.includes('aSeaweedPhase') && !fragmentSource.includes('aSeaweedPhase')) return;
                    let replaced = 0;
                    scene.traverse((object) => {
                        if (!object.userData || !object.userData.seaweedInstanced || object.userData.seaweedShaderFallbackApplied) return;
                        if (!object.userData.seaweedFallbackMaterial) return;
                        object.material = object.userData.seaweedFallbackMaterial;
                        object.userData.seaweedShaderFallbackApplied = true;
                        replaced++;
                    });
                    if (replaced) console.warn('DrifanTheck: seaweed shader fallback enabled; sway disabled, foliage retained.', { replaced });
                };
                renderer.debug.seaweedFallbackHookInstalled = true;
            }

            // 海底に長く留まった木片。漂流物の木材より暗く、砂に半分沈む。
            for (let i = 0; i < 26; i++) {
                const p = i < 4 ? randomNonLivingFloorPoint(2.2, 'rockside', i) : randomNonLivingFloorPoint(2.2);
                const length = 1.0 + Math.random() * 1.25;
                const wood = new THREE.Group();
                const log = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.13, length, 8, 4), creatureMats.wood);
                log.rotation.z = Math.PI * 0.5 + (Math.random() - 0.5) * 0.35;
                log.position.y = 0.07;
                wood.add(log);
                // 折れた枝先を少数だけ残し、均一な丸太ではなく海底に長くいた流木の輪郭に。
                for (let branch = 0; branch < 2; branch++) {
                    const branchLength = 0.32 + Math.random() * 0.34;
                    const branchMesh = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.018, 0.055, branchLength, 6, 2),
                        creatureMats.wood
                    );
                    const side = branch === 0 ? -1 : 1;
                    const direction = new THREE.Vector3(side * (0.55 + Math.random() * 0.25), 0.55 + Math.random() * 0.3, (Math.random() - 0.5) * 0.5).normalize();
                    branchMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
                    branchMesh.position.set((Math.random() - 0.5) * length * 0.55, 0.12, (Math.random() - 0.5) * 0.12);
                    wood.add(branchMesh);
                }
                for (let grain = 0; grain < 3; grain++) {
                    const line = new THREE.Mesh(new THREE.TorusGeometry(0.075 + grain * 0.008, 0.006, 4, 10), creatureMats.woodLight);
                    line.rotation.y = Math.PI * 0.5;
                    line.position.set(-length * 0.46 + grain * 0.025, 0.07, 0);
                    wood.add(line);
                }
                // 片端の欠けた木口を少し明るく見せる。
                const brokenEnd = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), creatureMats.woodLight);
                brokenEnd.position.set(length * 0.48, 0.07, 0);
                brokenEnd.scale.set(0.55, 0.72, 0.85);
                wood.add(brokenEnd);
                wood.scale.setScalar(1.5);
                wood.position.set(p[0], p[1], p[2]);
                wood.rotation.y = Math.random() * Math.PI * 2;
                wood.name = 'Seabed-Driftwood';
                scene.add(wood);
            }
        }


        // 海底の生き物に個体ごとの遊泳・歩行AIを与える。
        // 静的な岩・石は空間グリッドで検索し、生き物同士は現在位置を使って回避する。
        function updateSeabedMotion(time, deltaSeconds = 1 / 60) {
            if (!seabedAnimatedObjects || !seabedAnimatedObjects.length) return;
            const dt = Math.max(0.001, Math.min(deltaSeconds, 0.05));
            const physics = window.DrifanSeabedPhysics || null;
            const cellSize = physics ? physics.cellSize : 8;
            const staticGrid = physics ? physics.staticGrid : null;
            const living = seabedAnimatedObjects.filter(object =>
                object && object.userData && object.userData.isSeabedLife
            );

            // 空間グリッドから、その個体の近傍にある石だけを取り出す。
            const nearbyStaticObstacles = (x, z) => {
                if (!staticGrid) return [];
                const cx = Math.floor(x / cellSize);
                const cz = Math.floor(z / cellSize);
                const found = [];
                for (let dz = -1; dz <= 1; dz++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const bucket = staticGrid.get((cx + dx) + ',' + (cz + dz));
                        if (bucket) found.push(...bucket);
                    }
                }
                return found;
            };
            // 岩は円ではなく、生成時に測定した方向別の接地輪郭をそのまま衝突判定に使う。
            const rockBoundaryAtPosition = (x, z) => {
                if (!physics || !physics.rock || !physics.rock.footprint) {
                    return physics && physics.rock ? physics.rock.radius : 0;
                }
                const profile = physics.rock.footprint;
                const bins = physics.rock.bins || profile.length;
                const angle = Math.atan2(x - physics.rock.x, z - physics.rock.z);
                const t = ((angle + Math.PI) / (Math.PI * 2)) * bins;
                const base = Math.floor(t);
                const i0 = ((base % bins) + bins) % bins;
                const mix = t - base;
                return profile[i0] * (1 - mix) + profile[(i0 + 1) % bins] * mix;
            };

            const angleDelta = (from, to) => {
                let delta = (to - from + Math.PI) % (Math.PI * 2);
                if (delta < 0) delta += Math.PI * 2;
                return delta - Math.PI;
            };
            const smoothTurn = (current, target, maxStep) =>
                current + THREE.MathUtils.clamp(angleDelta(current, target), -maxStep, maxStep);

            // 海藻は既存のGPUシェーダーの揺れをそのまま使用。
            for (const object of seabedAnimatedObjects) {
                const data = object.userData || {};
                if (data.seaweedInstanced) {
                    const shader = object.material && object.material.userData.seaweedShader;
                    if (shader) shader.uniforms.uSeaweedTime.value = time;
                }
            }

            for (const object of living) {
                const data = object.userData;
                const kind = data.motionKind;
                const phase = data.motionPhase || 0;
                const radius = data.collisionRadius || 0.7;
                const obstacles = nearbyStaticObstacles(object.position.x, object.position.z);
                let avoidX = 0;
                let avoidZ = 0;

                // 岩の方向別の実輪郭からの距離で回避し、必要以上に広い円形空白を作らない。
                if (physics && physics.rock) {
                    const dx = object.position.x - physics.rock.x;
                    const dz = object.position.z - physics.rock.z;
                    const distance = Math.hypot(dx, dz) || 0.001;
                    const rockEdge = rockBoundaryAtPosition(object.position.x, object.position.z);
                    const surfaceGap = distance - rockEdge;
                    const safeGap = radius + 0.38;
                    if (surfaceGap < safeGap + 2.8) {
                        const strength = THREE.MathUtils.clamp((safeGap + 2.8 - surfaceGap) / 2.8, 0, 1);
                        avoidX += dx / distance * strength * 2.6;
                        avoidZ += dz / distance * strength * 2.6;
                    }
                }

                // 特大石だけを回避対象にする。小石・中石は上を通過できる。
                for (const obstacle of obstacles) {
                    if (!obstacle.blocking) continue;
                    const dx = object.position.x - obstacle.x;
                    const dz = object.position.z - obstacle.z;
                    const distance = Math.hypot(dx, dz) || 0.001;
                    const safeDistance = radius + obstacle.radius + 0.28;
                    if (distance < safeDistance + 1.5) {
                        const strength = THREE.MathUtils.clamp((safeDistance + 1.5 - distance) / 1.5, 0, 1);
                        avoidX += dx / distance * strength * 2.0;
                        avoidZ += dz / distance * strength * 2.0;
                    }
                }

                // 他の生き物とは個体サイズを合算した距離を確保する。
                for (const other of living) {
                    if (other === object) continue;
                    const otherData = other.userData || {};
                    const dx = object.position.x - other.position.x;
                    const dz = object.position.z - other.position.z;
                    const distance = Math.hypot(dx, dz) || 0.001;
                    const otherRadius = otherData.collisionRadius || 0.65;
                    const safeDistance = radius + otherRadius + 0.34;
                    if (distance < safeDistance + 1.7) {
                        const strength = THREE.MathUtils.clamp((safeDistance + 1.7 - distance) / 1.7, 0, 1);
                        avoidX += dx / distance * strength * 2.2;
                        avoidZ += dz / distance * strength * 2.2;
                    }
                }

                // 個体ごとに歩く・止まる・向きを変えるタイミングを変える。
                if (time >= data.nextMoveDecision) {
                    const movingChance = kind === 'starfish' ? 0.92 : kind === 'fish' ? 0.88 : 0.76;
                    data.isMoving = Math.random() < movingChance;
                    data.nextMoveDecision = time + (data.isMoving
                        ? 2.2 + Math.random() * 3.8
                        : 0.7 + Math.random() * 1.8);
                }
                if (time >= data.nextWanderChange) {
                    const turnAmount = kind === 'fish' ? 0.92 : kind === 'starfish' ? 0.42 : 0.72;
                    data.wanderHeading += (Math.random() - 0.5) * turnAmount * 2;
                    data.nextWanderChange = time + 2.2 + Math.random() * (kind === 'fish' ? 4.0 : 5.0);
                }

                // 一回の旋回中にも速度を少しずつ変える。急な加減速は避ける。
                if (time >= data.nextTurnRateChange) {
                    data.turnRateTarget = data.turnRateBase * (0.68 + Math.random() * 0.58);
                    data.nextTurnRateChange = time + 0.65 + Math.random() * 1.45;
                }
                data.turnRateCurrent += (data.turnRateTarget - data.turnRateCurrent)
                    * (1 - Math.exp(-dt * 1.25));

                // 生息範囲から離れすぎたら、自然に元の場所へ戻る方向へ舵を切る。
                const homeDX = data.baseX - object.position.x;
                const homeDZ = data.baseZ - object.position.z;
                const homeDistance = Math.hypot(homeDX, homeDZ);
                if (homeDistance > data.wanderRadius) {
                    avoidX += homeDX / Math.max(homeDistance, 0.001) * 2.4;
                    avoidZ += homeDZ / Math.max(homeDistance, 0.001) * 2.4;
                }

                const currentForwardX = -Math.sin(data.wanderHeading);
                const currentForwardZ = -Math.cos(data.wanderHeading);
                let desiredX = currentForwardX + avoidX;
                let desiredZ = currentForwardZ + avoidZ;
                // 行き詰まった直後は選んだ脱出方向を一定時間保ち、左右への反転を防ぐ。
                if (time < data.escapeUntil) {
                    desiredX = -Math.sin(data.escapeHeading) * 1.55 + avoidX * 0.24;
                    desiredZ = -Math.cos(data.escapeHeading) * 1.55 + avoidZ * 0.24;
                }
                const desiredLength = Math.hypot(desiredX, desiredZ);
                if (desiredLength > 0.001) {
                    desiredX /= desiredLength;
                    desiredZ /= desiredLength;
                    const targetYaw = Math.atan2(-desiredX, -desiredZ);
                    object.rotation.y = smoothTurn(object.rotation.y, targetYaw, data.turnRateCurrent * dt);
                    data.wanderHeading = smoothTurn(data.wanderHeading, targetYaw, data.turnRateCurrent * dt * 0.38);
                }

                const moving = data.isMoving ? 1 : 0;
                const speedFactor = kind === 'starfish' ? 0.35 : 1;
                // 体が実際に向いた方向へ進ませ、旋回中の横滑りを防ぐ。
                const facingX = -Math.sin(object.rotation.y);
                const facingZ = -Math.cos(object.rotation.y);
                const targetVX = facingX * data.moveSpeed * moving * speedFactor;
                const targetVZ = facingZ * data.moveSpeed * moving * speedFactor;
                const acceleration = 1 - Math.exp(-dt * (kind === 'fish' ? 3.8 : 2.8));
                data.velocityX += (targetVX - data.velocityX) * acceleration;
                data.velocityZ += (targetVZ - data.velocityZ) * acceleration;

                let nextX = object.position.x + data.velocityX * dt;
                let nextZ = object.position.z + data.velocityZ * dt;

                // 進入判定：ステアリングだけに頼らず、最後に必ず貫通を止める。
                let blocked = false;
                const rock = physics && physics.rock;
                if (rock) {
                    const d = Math.hypot(nextX - rock.x, nextZ - rock.z);
                    if (d < rockBoundaryAtPosition(nextX, nextZ) + radius + 0.30) blocked = true;
                }
                if (!blocked && staticGrid) {
                    const near = nearbyStaticObstacles(nextX, nextZ);
                    blocked = near.some(obstacle => obstacle.blocking &&
                        Math.hypot(nextX - obstacle.x, nextZ - obstacle.z) < radius + obstacle.radius + 0.24
                    );
                }
                if (!blocked) {
                    for (const other of living) {
                        if (other === object) continue;
                        const otherRadius = other.userData.collisionRadius || 0.65;
                        if (Math.hypot(nextX - other.position.x, nextZ - other.position.z) < radius + otherRadius + 0.22) {
                            blocked = true;
                            break;
                        }
                    }
                }

                if (blocked) {
                    data.velocityX *= 0.18;
                    data.velocityZ *= 0.18;
                    // 衝突フレームごとに乱数で向きを変えず、脱出方向を一度だけ決めて維持する。
                    if (time >= data.escapeUntil) {
                        const side = Math.sin(data.motionPhase + time * 0.17) >= 0 ? 1 : -1;
                        const turn = side * (1.05 + Math.random() * 0.38);
                        data.escapeHeading = object.rotation.y + turn;
                        data.escapeUntil = time + 1.35 + Math.random() * 0.85;
                        data.wanderHeading = data.escapeHeading;
                    }
                    data.isMoving = true;
                    data.nextWanderChange = Math.max(data.nextWanderChange, time + 1.6);
                    nextX = object.position.x;
                    nextZ = object.position.z;
                }

                object.position.x = nextX;
                object.position.z = nextZ;
                const groundY = seabed && seabed.userData && typeof seabed.userData.heightAt === 'function'
                    ? seabed.userData.heightAt(nextX, nextZ) : data.baseY;

                // 小石・中石の上では、地面との距離に応じて少しだけ持ち上げて通過する。
                // 特大石は blocking 扱いなので、この乗り越え処理の対象外。
                let stepLift = 0;
                for (const obstacle of obstacles) {
                    if (obstacle.blocking) continue;
                    const d = Math.hypot(nextX - obstacle.x, nextZ - obstacle.z);
                    const reach = radius + obstacle.radius + 0.16;
                    if (d < reach) {
                        const proximity = THREE.MathUtils.clamp((reach - d) / 0.48, 0, 1);
                        const lift = Math.min(0.22, 0.055 + obstacle.radius * 0.10) * proximity;
                        stepLift = Math.max(stepLift, lift);
                    }
                }

                if (kind === 'fish') {
                    object.position.y = groundY + 0.12 + stepLift + Math.sin(time * 2.0 + phase) * 0.075;
                    object.rotation.z = Math.sin(time * 1.4 + phase) * 0.035;
                    (data.finMeshes || []).forEach((fin, index) => {
                        fin.rotation.y = Math.sin(time * 7.0 + phase + index * 0.8) * 0.22;
                        fin.rotation.z = Math.cos(time * 6.0 + phase + index * 0.6) * 0.11;
                    });
                } else if (kind === 'crab' || kind === 'hermit') {
                    object.position.y = groundY + stepLift
                        + Math.abs(Math.sin(time * 7.5 + phase)) * Math.min(0.025, Math.hypot(data.velocityX, data.velocityZ) * 0.035);
                    const travelSpeed = Math.hypot(data.velocityX, data.velocityZ);
                    const gaitStrength = THREE.MathUtils.clamp(
                        travelSpeed / Math.max(0.08, data.moveSpeed * 0.48), 0.10, 1
                    );
                    const gaitSpeed = (4.0 + data.moveSpeed * 5.0) * (0.42 + gaitStrength * 0.58);
                    const limbsPerSide = kind === 'hermit' ? 3 : 4;
                    (data.limbMeshes || []).forEach((limb, index) => {
                        const baseZ = limb.userData.baseGaitRotationZ || 0;
                        const baseX = limb.userData.baseGaitRotationX || 0;
                        const legIndex = index % limbsPerSide;
                        const sidePhase = index < limbsPerSide ? 0 : Math.PI;
                        const pairPhase = (legIndex % 2 === 0 ? 0 : Math.PI)
                            + sidePhase + Math.floor(legIndex / 2) * 0.58 + data.gaitPhase;
                        limb.rotation.z = baseZ + Math.sin(time * gaitSpeed + pairPhase) * 0.17 * gaitStrength;
                        limb.rotation.x = baseX + Math.cos(time * gaitSpeed + pairPhase) * 0.075 * gaitStrength;
                    });
                } else if (kind === 'starfish') {
                    object.position.y = groundY + stepLift + 0.012;
                    object.rotation.z = Math.sin(time * 0.45 + phase) * 0.018;
                }
            }
        }

        function createRock() {
            const geometry = new THREE.IcosahedronGeometry(3.5, 4);
            const pos = geometry.attributes.position;

            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i);
                let y = pos.getY(i);
                let z = pos.getZ(i);

                const len = Math.sqrt(x * x + y * y + z * z);
                const nx = x / len;
                const ny = y / len;
                const nz = z / len;

                const warp = Math.sin(nx * 3.2 + ny * 2.1 + nz * 1.8) * 2.0 
                           + Math.cos(nx * 1.8 - nz * 3.8) * 1.6;

                const sharpSpike = Math.pow(Math.abs(Math.sin(nx * 5.2 + ny * 3.5)), 2.5) * 1.85
                                 + Math.pow(Math.abs(Math.cos(nz * 6.0 + nx * 3.8)), 2.6) * 1.65;

                const crag = Math.sin(nx * 8.5 + ny * 6.5) * Math.cos(nz * 7.5 + ny * 4.0) * 0.4;
                const gouge = Math.sin(nx * 2.2 + 0.8) * Math.cos(nz * 2.8) * 2.0;

                const radiusScale = 0.72 + (warp * 0.28) + (sharpSpike * 0.28) + (crag * 0.15) + (gouge * 0.22);

                x = nx * len * radiusScale;
                y = ny * len * radiusScale;
                z = nz * len * radiusScale;

                if (y > 0) {
                    y *= 1.25;
                    y += Math.pow(Math.max(0, ny), 1.8) * 1.35 * (1.0 + Math.sin(nx * 4.5) * 0.5);
                } else {
                    y *= 0.85;
                }

                x += Math.sin(y * 0.45) * 1.3;
                z += Math.cos(y * 0.35) * 1.0;

                pos.setXYZ(i, x, y, z);
            }

            geometry.computeVertexNormals();

            // 岩肌にごく細かな色むらを加え、形や基調色はそのままに自然な石質感へ
            const colors = [];
            const baseRockColor = new THREE.Color(0x546270);
            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
                const broad = Math.sin(x * 1.7 + z * 0.8) * Math.cos(y * 1.25 - z * 1.1);
                const fine = Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.4 - x * 2.2);
                const shade = 0.94 + broad * 0.035 + fine * 0.018;
                colors.push(baseRockColor.r * shade, baseRockColor.g * shade, baseRockColor.b * shade);
            }
            geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

            const material = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                vertexColors: true,
                roughness: 0.94,
                metalness: 0.0,
                emissive: 0x080d12,
                flatShading: false
            });

            rock = new THREE.Mesh(geometry, material);
            rock.position.set(0, 1.4, 0);
            // 砂地との接地面に厚みを持たせ、少し埋まって見えるよう全体を控えめに拡大。
            rock.scale.setScalar(1.06);
            // 太陽光による投影影は使わず、岩肌そのものの陰影と色むらを残す
            rock.castShadow = false;
            rock.receiveShadow = false;
            scene.add(rock);
        }

        function createSingleBottle(message, startPos) {
            const bottleGroup = new THREE.Group();

            const bottlePoints = [
                new THREE.Vector2(0.00, 0.00),
                new THREE.Vector2(0.12, 0.02),
                new THREE.Vector2(0.15, 0.08),
                new THREE.Vector2(0.15, 0.55),
                new THREE.Vector2(0.14, 0.65),
                new THREE.Vector2(0.09, 0.75),
                new THREE.Vector2(0.06, 0.85),
                new THREE.Vector2(0.06, 1.10),
                new THREE.Vector2(0.075, 1.13),
                new THREE.Vector2(0.075, 1.17),
                new THREE.Vector2(0.055, 1.18)
            ];

            const bottleGeo = new THREE.LatheGeometry(bottlePoints, 24);
            const glassColor = 0x8c5e35; 

            const glassMat = new THREE.MeshPhysicalMaterial({
                color: glassColor,
                transmission: 0.9,
                opacity: 0.95,
                transparent: true,
                roughness: 0.05,
                metalness: 0.0,
                ior: 1.52,
                thickness: 0.25,
                clearcoat: 1.0,
                clearcoatRoughness: 0.08
            });

            const bottleMesh = new THREE.Mesh(bottleGeo, glassMat);
            bottleGroup.add(bottleMesh);

            const corkGeo = new THREE.CylinderGeometry(0.054, 0.048, 0.16, 16);
            const corkMat = new THREE.MeshStandardMaterial({ color: 0x8c5933, roughness: 0.92 });
            const corkMesh = new THREE.Mesh(corkGeo, corkMat);
            corkMesh.position.y = 1.16;
            corkMesh.name = "cork";
            bottleGroup.add(corkMesh);

            const letterGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.46, 16);
            const letterMat = new THREE.MeshStandardMaterial({ color: 0xf2e3c6, roughness: 0.75 });
            const letterMesh = new THREE.Mesh(letterGeo, letterMat);
            letterMesh.position.set(0, 0.32, 0);
            letterMesh.rotation.z = 0.08;
            letterMesh.name = "letter";
            bottleGroup.add(letterMesh);

            const stringGeo = new THREE.TorusGeometry(0.054, 0.009, 8, 16);
            const stringMat = new THREE.MeshStandardMaterial({ color: 0xa8201a, roughness: 0.6 });
            const stringMesh = new THREE.Mesh(stringGeo, stringMat);
            stringMesh.rotation.x = Math.PI / 2;
            stringMesh.position.set(0, 0.32, 0);
            stringMesh.name = "string";
            bottleGroup.add(stringMesh);

            bottleMesh.rotation.z = -Math.PI / 2;
            corkMesh.rotation.z = -Math.PI / 2;
            corkMesh.position.set(1.16, 0, 0);
            letterMesh.rotation.z = -Math.PI / 2;
            letterMesh.position.set(0.32, -0.01, 0);
            stringMesh.rotation.y = Math.PI / 2;
            stringMesh.position.set(0.32, -0.01, 0);

            bottleGroup.scale.set(3.5, 3.5, 3.5);

            if (startPos) {
                bottleGroup.position.copy(startPos);
            } else {
                bottleGroup.position.set((Math.random() - 0.5) * 300, -0.05, (Math.random() - 0.5) * 200 - 20);
            }
            
            bottleGroup.userData = {
                baseSpeedX: -0.015 + (Math.random() - 0.5) * 0.01,
                baseSpeedZ: 0.022 + (Math.random() - 0.5) * 0.01,
                vx: 0,
                vz: 0,
                baseRotSpeed: 0.002 + (Math.random() - 0.5) * 0.002,
                rotSpeed: 0.002,
                phase: Math.random() * Math.PI * 2,
                bobHeight: 0.07 + Math.random() * 0.03,
                isBottle: true,
                encounterId: null,
                message: message || PRESET_MESSAGES[Math.floor(Math.random() * PRESET_MESSAGES.length)],
                isSinking: false
            };
            
            scene.add(bottleGroup);
            floaters.push(bottleGroup);
            return bottleGroup;
        }

        function createNewBottle(message) {
            const dir = new THREE.Vector3(0, 0, -1);
            dir.applyQuaternion(camera.quaternion);
            dir.y = 0;
            
            if (dir.lengthSq() < 0.0001) {
                dir.set(0, 0, -1);
            } else {
                dir.normalize();
            }
            
            const pos = camera.position.clone().add(dir.multiplyScalar(8));
            pos.y = -0.05;
            
            createSingleBottle(message, pos);
            spawnRipple(pos); 

            const maxBottles = (window.DrifanConfig && DrifanConfig.limits.maxPlayerBottles) || 40; 
            let currentBottleCount = 0;
            for (let i = 0; i < floaters.length; i++) {
                if (floaters[i].userData.isBottle) currentBottleCount++;
            }
            
            if (currentBottleCount > maxBottles) {
                for (let i = 0; i < floaters.length; i++) {
                    if (floaters[i].userData.isBottle && !floaters[i].userData.isSinking) {
                        const oldBottle = floaters[i];
                        if (window.DrifanObjects) {
                            DrifanObjects.removeSceneObject(scene, oldBottle, { dispose: true, array: floaters });
                        } else {
                            scene.remove(oldBottle);
                            floaters.splice(i, 1);
                        }
                        break;
                    }
                }
            }
        }

        function createFloaters(bottleCount = 12, woodCount = 120, lanternCount = 15, watchCount = 4, recordCount = 4, glassBallCount = 15, boatCount = 5) {
            floaters = [];

            for(let i=0; i<bottleCount; i++) {
                createSingleBottle();
            }

            function createBentSegment(woodMaterial, radiusBase, radiusMid, radiusTip, len1, len2, bendAngleY, bendAngleZ) {
                const group = new THREE.Group();

                const geo1 = new THREE.CylinderGeometry(radiusMid, radiusBase, len1, 8);
                const mesh1 = new THREE.Mesh(geo1, woodMaterial);
                mesh1.rotation.z = -Math.PI / 2;
                mesh1.position.x = len1 / 2;
                group.add(mesh1);

                const joint = new THREE.Group();
                joint.position.set(len1, 0, 0);
                joint.rotation.y = bendAngleY;
                joint.rotation.z = bendAngleZ;

                const geo2 = new THREE.CylinderGeometry(radiusTip, radiusMid, len2, 8);
                const mesh2 = new THREE.Mesh(geo2, woodMaterial);
                mesh2.rotation.z = -Math.PI / 2;
                mesh2.position.x = len2 / 2;
                joint.add(mesh2);

                group.add(joint);
                group.position.x = -(len1 + len2 * Math.cos(bendAngleY)) / 2;
                return { group, joint };
            }

            for (let i = 0; i < woodCount; i++) {
                const floaterGroup = new THREE.Group();
                const typeChoice = Math.random();
                const woodMaterial = new THREE.MeshStandardMaterial({
                    color: new THREE.Color().setHSL(0.075 + Math.random() * 0.025, 0.28 + Math.random() * 0.18, 0.19 + Math.random() * 0.13),
                    roughness: 0.94,
                    metalness: 0.02,
                    flatShading: true
                });

                const addLog = (parent, length, radius, x, y, z, taper = 0.72) => {
                    const geo = new THREE.CylinderGeometry(radius * taper, radius, length, 7);
                    const mesh = new THREE.Mesh(geo, woodMaterial);
                    mesh.rotation.z = Math.PI / 2;
                    mesh.position.set(x, y, z);
                    parent.add(mesh);
                    return mesh;
                };

                if (typeChoice < 0.22) {
                    // 細長い流木：枝の根元を幹に重ね、一本につながった形にする
                    const mainLength = 5.8 + Math.random() * 2.8;
                    const mainRadius = 0.11 + Math.random() * 0.06;
                    addLog(floaterGroup, mainLength, mainRadius, 0, 0, 0, 0.5);

                    if (Math.random() < 0.55) {
                        const branchLength = 1.35 + Math.random() * 0.55;
                        const branchAngle = 0.55 + Math.random() * 0.28;
                        const attachX = -0.2 + Math.random() * 1.5;
                        const attachY = mainRadius * 0.72;
                        const branch = addLog(
                            floaterGroup,
                            branchLength,
                            0.045 + Math.random() * 0.018,
                            attachX + Math.cos(branchAngle) * branchLength * 0.43,
                            attachY + Math.sin(branchAngle) * branchLength * 0.43,
                            0.015,
                            0.35
                        );
                        branch.rotation.z = -branchAngle;
                    }
                    floaterGroup.scale.set(1, 0.9, 0.9);
                } else if (typeChoice < 0.42) {
                    // 小さく短い枝
                    addLog(floaterGroup, 1.5 + Math.random() * 1.0, 0.13 + Math.random() * 0.06, 0, 0, 0, 0.55);
                    if (Math.random() < 0.65) {
                        const twig = addLog(floaterGroup, 1.0 + Math.random() * 0.6, 0.065, 0.15, 0.28, 0, 0.35);
                        twig.rotation.z = Math.PI / 2 - 0.55;
                    }
                    floaterGroup.scale.setScalar(0.72 + Math.random() * 0.18);
                } else if (typeChoice < 0.64) {
                    // 太くて大きな丸太
                    addLog(floaterGroup, 3.2 + Math.random() * 1.8, 0.32 + Math.random() * 0.12, 0, 0, 0, 0.78);
                    addLog(floaterGroup, 1.2, 0.12, -0.35, 0.28, 0.08, 0.5);
                    floaterGroup.scale.setScalar(1.15 + Math.random() * 0.25);
                } else if (typeChoice < 0.84) {
                    // 二股・三股に分かれた枝
                    addLog(floaterGroup, 3.5 + Math.random() * 1.4, 0.22, -0.1, 0, 0, 0.62);
                    const branchA = addLog(floaterGroup, 2.0, 0.105, 0.75, 0.48, 0, 0.45);
                    branchA.rotation.z = Math.PI / 2 - 0.58;
                    const branchB = addLog(floaterGroup, 1.65, 0.09, -0.55, -0.35, 0.05, 0.4);
                    branchB.rotation.z = Math.PI / 2 + 0.65;
                } else {
                    // これまでの雰囲気に近い、標準的な曲がり枝
                    const angleY = (0.3 + Math.random() * 0.55) * (Math.random() < 0.5 ? 1 : -1);
                    const { group, joint } = createBentSegment(
                        woodMaterial,
                        0.2 + Math.random() * 0.08,
                        0.14 + Math.random() * 0.06,
                        0.07 + Math.random() * 0.04,
                        2.2 + Math.random() * 1.0,
                        1.8 + Math.random() * 1.0,
                        angleY,
                        (Math.random() - 0.5) * 0.22
                    );
                    floaterGroup.add(group);
                    if (Math.random() < 0.6) {
                        const twig = addLog(joint, 1.3, 0.07, 0.5, 0.22, 0, 0.35);
                        twig.rotation.z = Math.PI / 2 - 0.5;
                    }
                    floaterGroup.scale.setScalar(0.85 + Math.random() * 0.35);
                }

                floaterGroup.position.x = (Math.random() - 0.5) * 300;
                floaterGroup.position.z = (Math.random() - 0.5) * 200 - 20;
                floaterGroup.position.y = 0;
                floaterGroup.rotation.y = Math.random() * Math.PI * 2;

                const baseRot = (Math.random() - 0.5) * 0.004;
                floaterGroup.userData = {
                    baseSpeedX: -0.015 - Math.random() * 0.015,
                    baseSpeedZ: 0.02 + Math.random() * 0.02,
                    vx: 0,
                    vz: 0,
                    baseRotSpeed: baseRot,
                    rotSpeed: baseRot,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.05 + Math.random() * 0.04,
                    isBottle: false,
                    isDriftwood: true
                };

                scene.add(floaterGroup);
                floaters.push(floaterGroup);
            }
            const glowMat = new THREE.ShaderMaterial({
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
                    varying vec3 vNormal;
                    varying vec3 vViewPosition;
                    uniform float glowOpacity;
                    void main() {
                        vec3 normal = normalize(vNormal);
                        vec3 viewDir = normalize(vViewPosition);
                        
                        float intensity = max(dot(normal, viewDir), 0.0);
                        intensity = pow(intensity, 2.5);
                        vec3 color = vec3(1.0, 0.62, 0.30);
                        gl_FragColor = vec4(color, intensity * 0.3 * glowOpacity);
                    }
                `,
                uniforms: { glowOpacity: { value: 1.0 } },
                blending: THREE.AdditiveBlending, 
                transparent: true,
                depthWrite: false,
                depthTest: true, 
                side: THREE.FrontSide
            });
            
            const glowGeo = new THREE.SphereGeometry(3.2, 16, 16);

            // ランタン全体でGeometryとMaterialを共有し、重複生成を避ける
            const lanternMetalMat = new THREE.MeshStandardMaterial({
                color: 0x15181a, roughness: 0.7, metalness: 0.3, flatShading: true
            });
            const lanternGlassMat = new THREE.MeshStandardMaterial({
                color: 0xffffff, transparent: true, opacity: 0.15,
                roughness: 0.02, metalness: 0.9, side: THREE.DoubleSide
            });
            const lanternCandleMat = new THREE.MeshBasicMaterial({ color: 0xffd09a });
            const lanternBaseGeo = new THREE.BoxGeometry(0.6, 0.08, 0.6);
            const lanternGlassGeo = new THREE.BoxGeometry(0.52, 0.72, 0.52);
            const lanternPillarGeo = new THREE.BoxGeometry(0.04, 0.7, 0.04);
            const lanternRoofBaseGeo = new THREE.BoxGeometry(0.66, 0.04, 0.66);
            const lanternRoofGeo = new THREE.CylinderGeometry(0.08, 0.33, 0.4, 4);
            lanternRoofGeo.rotateY(Math.PI / 4);
            const lanternCapGeo = new THREE.BoxGeometry(0.16, 0.08, 0.16);
            const lanternRingGeo = new THREE.TorusGeometry(0.15, 0.015, 8, 16);
            const lanternCandleGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.35, 16);

            const rareLanternIndex = lanternCount > 0 ? Math.floor(Math.random() * lanternCount) : -1;
            for(let i=0; i<lanternCount; i++) {
                const lanternGroup = new THREE.Group();

                const baseGeo = lanternBaseGeo;
                const base = new THREE.Mesh(baseGeo, lanternMetalMat);
                base.position.y = 0.04;
                lanternGroup.add(base);

                const glassGeo = lanternGlassGeo;
                const glassMat = lanternGlassMat;
                const glass = new THREE.Mesh(glassGeo, glassMat);
                glass.position.y = 0.43; 
                lanternGroup.add(glass);

                const pillarGeo = lanternPillarGeo;
                const positions = [
                    [-0.28, 0.28], [0.28, 0.28], 
                    [-0.28, -0.28], [0.28, -0.28]
                ];
                positions.forEach(pos => {
                    const pillar = new THREE.Mesh(pillarGeo, lanternMetalMat);
                    pillar.position.set(pos[0], 0.43, pos[1]);
                    lanternGroup.add(pillar);
                });

                const roofBaseGeo = lanternRoofBaseGeo;
                const roofBase = new THREE.Mesh(roofBaseGeo, lanternMetalMat);
                roofBase.position.y = 0.8;
                lanternGroup.add(roofBase);

                const roofGeo = lanternRoofGeo; 
                const roof = new THREE.Mesh(roofGeo, lanternMetalMat);
                roof.position.y = 1.02;
                lanternGroup.add(roof);

                const capGeo = lanternCapGeo;
                const cap = new THREE.Mesh(capGeo, lanternMetalMat);
                cap.position.y = 1.26;
                lanternGroup.add(cap);

                const ringGeo = lanternRingGeo;
                const ring = new THREE.Mesh(ringGeo, lanternMetalMat);
                ring.position.y = 1.45;
                lanternGroup.add(ring);

                const candleGeo = lanternCandleGeo;
                const candleMat = lanternCandleMat;
                const candle = new THREE.Mesh(candleGeo, candleMat);
                candle.position.y = 0.25;
                lanternGroup.add(candle);

                const pLight = new THREE.PointLight(0xffc58f, 0.5, 12.0);
                pLight.position.y = 0.4;
                pLight.name = "pLight";
                lanternGroup.add(pLight);

                const isNightExtra = i >= lanternCount - 2;
                const individualGlowMat = isNightExtra ? glowMat.clone() : glowMat;
                if (isNightExtra) individualGlowMat.uniforms.glowOpacity.value = 0;
                const glow = new THREE.Mesh(glowGeo, individualGlowMat);
                glow.position.y = 0.4;
                glow.name = "glow";
                glow.frustumCulled = false; 
                glow.renderOrder = 1;       
                glow.raycast = function() {}; 
                lanternGroup.add(glow);

                lanternGroup.scale.set(1.5, 1.5, 1.5);
                lanternGroup.position.x = (Math.random() - 0.5) * 300;
                lanternGroup.position.z = (Math.random() - 0.5) * 200 - 20;
                lanternGroup.position.y = 0;
                const isRareLantern = i === rareLanternIndex;
                if (isRareLantern) {
                    // レア個体は視界に入りやすい中央寄りへ配置する（モデル形状は変更しない）。
                    lanternGroup.position.set((Math.random() - 0.5) * 42, 0, -10 - Math.random() * 24);
                    const fireflyMat = new THREE.MeshBasicMaterial({ color: 0xffefcf, transparent: true, opacity: 0.72, depthWrite: false });
                    for (let n = 0; n < 5; n++) {
                        const mote = new THREE.Mesh(new THREE.SphereGeometry(0.018 + Math.random() * 0.012, 8, 8), fireflyMat.clone());
                        const angle = n / 5 * Math.PI * 2;
                        mote.position.set(Math.cos(angle) * 0.48, 0.25 + Math.sin(n * 2.4) * 0.28, Math.sin(angle) * 0.48);
                        mote.name = "firefly-mote";
                        mote.userData.sparklePhase = n * 1.7 + Math.random();
                        lanternGroup.add(mote);
                    }
                    const trimMat = new THREE.MeshStandardMaterial({ color: 0x9b8050, metalness: 0.68, roughness: 0.38 });
                    // ガラス窓の上下に細い真鍮の縁取りを加え、枠の精度を上げる
                    [0.075, 0.79].forEach(y => {
                        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.62), trimMat);
                        trim.position.y = y;
                        trim.name = "lantern-brass-trim";
                        lanternGroup.add(trim);
                    });
                    const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 6, 24, Math.PI * 1.35), new THREE.MeshStandardMaterial({ color: 0xd9c99b, metalness: 0.65, roughness: 0.3, emissive: 0x493d20, emissiveIntensity: 0.12 }));
                    crescent.position.set(0, 1.58, 0);
                    crescent.name = "firefly-crescent";
                    lanternGroup.add(crescent);
                    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), new THREE.MeshStandardMaterial({ color: 0xe4cc91, metalness: 0.62, roughness: 0.32, emissive: 0x493d20, emissiveIntensity: 0.08 }));
                    finial.position.set(0, 1.72, 0);
                    finial.name = "lantern-star-finial";
                    lanternGroup.add(finial);
                }
                lanternGroup.userData = {
                    baseSpeedX: -0.01 + (Math.random() - 0.5) * 0.005,
                    baseSpeedZ: 0.015 + (Math.random() - 0.5) * 0.01,
                    vx: 0,
                    vz: 0,
                    baseRotSpeed: (Math.random() - 0.5) * 0.01,
                    rotSpeed: 0,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.03 + Math.random() * 0.02,
                    isBottle: false,
                    isLantern: true,
                    isNightExtra: isNightExtra,
                    isRareLantern: isRareLantern
                };
                scene.add(lanternGroup);
                floaters.push(lanternGroup);
            }

            const rareWatchIndex = watchCount > 0 ? Math.floor(Math.random() * watchCount) : -1;
            for(let i=0; i<watchCount; i++) {
                const watchGroup = new THREE.Group();
                const isRareWatch = i === rareWatchIndex;
                
                const brassMat = new THREE.MeshStandardMaterial({
                    color: isRareWatch ? 0x9b7b45 : 0xb5a642, roughness: isRareWatch ? 0.48 : 0.3, metalness: isRareWatch ? 0.58 : 0.8
                });
                const faceMat = new THREE.MeshStandardMaterial({
                    color: isRareWatch ? 0xf1e7d2 : 0xfffae6, roughness: 0.9, metalness: 0.1
                });
                
                const bodyGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.1, 16);
                const body = new THREE.Mesh(bodyGeo, brassMat);
                watchGroup.add(body);
                
                const faceGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.12, 16);
                const face = new THREE.Mesh(faceGeo, faceMat);
                watchGroup.add(face);
                
                const handsMat = new THREE.MeshStandardMaterial({
                    color: 0x1a1a1a, roughness: 0.6, metalness: 0.4
                });
                
                const hourHandGeo = new THREE.BoxGeometry(0.015, 0.005, 0.12);
                hourHandGeo.translate(0, 0, 0.05); 
                const hourHand = new THREE.Mesh(hourHandGeo, handsMat);
                hourHand.position.set(0, 0.065, 0); 
                hourHand.rotation.y = Math.PI * (Math.random() * 2); 
                watchGroup.add(hourHand);
                
                const minuteHandGeo = new THREE.BoxGeometry(0.01, 0.005, 0.18);
                minuteHandGeo.translate(0, 0, 0.08);
                const minuteHand = new THREE.Mesh(minuteHandGeo, handsMat);
                minuteHand.position.set(0, 0.07, 0); 
                minuteHand.rotation.y = Math.PI * (Math.random() * 2);
                watchGroup.add(minuteHand);
                
                const pinGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.02, 8);
                const pin = new THREE.Mesh(pinGeo, brassMat);
                pin.position.set(0, 0.075, 0);
                watchGroup.add(pin);
                
                const glassGeo = new THREE.SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
                const glassMat = new THREE.MeshPhysicalMaterial({
                    color: 0xffffff, transmission: 0.9, opacity: 1, transparent: true, roughness: 0.1, metalness: 0.1
                });
                const glass = new THREE.Mesh(glassGeo, glassMat);
                glass.position.y = 0.05;
                glass.scale.y = 0.3; 
                watchGroup.add(glass);
                
                const crownGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8);
                const crown = new THREE.Mesh(crownGeo, brassMat);
                crown.position.set(0, 0, -0.34);
                crown.rotation.x = Math.PI / 2;
                watchGroup.add(crown);
                
                const ringGeo = new THREE.TorusGeometry(0.1, 0.02, 8, 16);
                const ring = new THREE.Mesh(ringGeo, brassMat);
                ring.position.set(0, 0, -0.46);
                watchGroup.add(ring);

                if (isRareWatch) {
                    // 文字盤の外周を二重ベゼルにし、12個の目盛りを立体的に配置
                    const bezelMat = new THREE.MeshStandardMaterial({ color: 0xb18b4e, metalness: 0.78, roughness: 0.3 });
                    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.274, 0.009, 6, 64), bezelMat);
                    bezel.rotation.x = Math.PI / 2;
                    bezel.position.y = 0.061;
                    watchGroup.add(bezel);
                    const innerBezel = new THREE.Mesh(new THREE.TorusGeometry(0.238, 0.0035, 5, 64), new THREE.MeshStandardMaterial({ color: 0x9b825b, metalness: 0.55, roughness: 0.48 }));
                    innerBezel.rotation.x = Math.PI / 2;
                    innerBezel.position.y = 0.063;
                    watchGroup.add(innerBezel);
                    const indexMat = new THREE.MeshStandardMaterial({ color: 0x80653b, metalness: 0.48, roughness: 0.52 });
                    for (let tick = 0; tick < 60; tick++) {
                        const angle = tick / 60 * Math.PI * 2;
                        const major = tick % 5 === 0;
                        const marker = new THREE.Mesh(new THREE.BoxGeometry(major ? 0.012 : 0.005, 0.003, major ? 0.026 : 0.012), indexMat);
                        marker.position.set(Math.sin(angle) * 0.218, 0.064, Math.cos(angle) * 0.218);
                        marker.rotation.y = angle;
                        watchGroup.add(marker);
                    }
                    const starShape = new THREE.Shape();
                    for (let p = 0; p < 10; p++) {
                        const angle = Math.PI / 2 + p * Math.PI / 5;
                        const radius = p % 2 === 0 ? 0.052 : 0.024;
                        const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
                        if (p === 0) starShape.moveTo(x, y); else starShape.lineTo(x, y);
                    }
                    starShape.closePath();
                    const centerStar = new THREE.Mesh(new THREE.ShapeGeometry(starShape), new THREE.MeshStandardMaterial({ color: 0xc5a45d, metalness: 0.68, roughness: 0.3, side: THREE.DoubleSide }));
                    centerStar.rotation.x = -Math.PI / 2;
                    centerStar.position.set(0, 0.079, 0);
                    centerStar.name = "watch-center-star";
                    watchGroup.add(centerStar);
                    // 潮風の懐中時計：細く長い真鍮色の鎖を、上部の環からゆるやかに垂らす
                    const chainCurve = new THREE.CatmullRomCurve3([
                        new THREE.Vector3(0, 0, -0.46),
                        new THREE.Vector3(-0.04, -0.025, -0.66),
                        new THREE.Vector3(-0.13, -0.04, -0.86),
                        new THREE.Vector3(-0.1, -0.035, -1.08),
                        new THREE.Vector3(0.02, -0.02, -1.28),
                        new THREE.Vector3(0.16, -0.015, -1.38)
                    ]);
                    const chain = new THREE.Mesh(
                        new THREE.TubeGeometry(chainCurve, 48, 0.009, 6, false),
                        new THREE.MeshStandardMaterial({ color: 0x9b7b45, metalness: 0.62, roughness: 0.52 })
                    );
                    chain.name = "antique-watch-chain";
                    watchGroup.add(chain);
                    // ケースに控えめな経年の縁取り
                    const patinaRing = new THREE.Mesh(
                        new THREE.TorusGeometry(0.285, 0.008, 6, 32),
                        new THREE.MeshStandardMaterial({ color: 0x6e684b, metalness: 0.35, roughness: 0.78 })
                    );
                    patinaRing.position.y = 0.058;
                    watchGroup.add(patinaRing);
                    const crownRim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 6, 24), bezelMat);
                    crownRim.position.set(0, 0, -0.34);
                    crownRim.rotation.x = Math.PI / 2;
                    watchGroup.add(crownRim);
                }

                watchGroup.scale.set(1.5, 1.5, 1.5);
                watchGroup.position.x = (Math.random() - 0.5) * 300;
                watchGroup.position.z = (Math.random() - 0.5) * 200 - 20;
                if (isRareWatch) watchGroup.position.set((Math.random() - 0.5) * 42, 0, -10 - Math.random() * 24);
                watchGroup.position.y = 0;
                
                watchGroup.userData = {
                    baseSpeedX: -0.01 + (Math.random() - 0.5) * 0.005,
                    baseSpeedZ: 0.015 + (Math.random() - 0.5) * 0.01,
                    vx: 0, vz: 0,
                    baseRotSpeed: (Math.random() - 0.5) * 0.01,
                    rotSpeed: 0,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.04 + Math.random() * 0.02,
                    isBottle: false,
                    isWatch: true,
                    isRareWatch: isRareWatch
                };
                scene.add(watchGroup);
                floaters.push(watchGroup);
            }

            const rareRecordIndex = recordCount > 0 ? Math.floor(Math.random() * recordCount) : -1;
            for(let i = 0; i < recordCount; i++) {
                const recordGroup = new THREE.Group();
                
                const vinylMat = new THREE.MeshStandardMaterial({
                    color: 0x050505, roughness: 0.3, metalness: 0.1
                });
                const vinylGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.02, 32);
                const vinyl = new THREE.Mesh(vinylGeo, vinylMat);
                recordGroup.add(vinyl);
                
                for(let r = 0; r < 6; r++) {
                    const ringGeo = new THREE.TorusGeometry(0.18 + r * 0.045, 0.003, 4, 32);
                    const ringMat = new THREE.MeshStandardMaterial({
                        color: 0x1a1a1a, roughness: 0.3, metalness: 0.8
                    });
                    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
                    ringMesh.rotation.x = Math.PI / 2;
                    ringMesh.position.y = 0.011; 
                    recordGroup.add(ringMesh);
                }

                const isRareRecord = i === rareRecordIndex;
                const labelColors = [0x8b0000, 0xdaa520, 0x2f4f4f, 0x696969];
                const labelMat = new THREE.MeshStandardMaterial({
                    color: isRareRecord ? 0xb99a5c : labelColors[i % labelColors.length],
                    roughness: 0.9, metalness: isRareRecord ? 0.18 : 0.0
                });
                const labelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.025, 32);
                const label = new THREE.Mesh(labelGeo, labelMat);
                recordGroup.add(label);
                
                const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
                const holeGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.03, 16);
                const hole = new THREE.Mesh(holeGeo, holeMat);
                recordGroup.add(hole);

                if (isRareRecord) {
                    // 途切れた輪ではなく、輪郭が自然な三日月形の薄い銀色プレート
                    const moonShape = new THREE.Shape();
                    moonShape.moveTo(0.105, 0.12);
                    moonShape.bezierCurveTo(-0.015, 0.17, -0.145, 0.075, -0.145, -0.045);
                    moonShape.bezierCurveTo(-0.145, -0.16, -0.035, -0.205, 0.075, -0.15);
                    moonShape.bezierCurveTo(-0.005, -0.145, -0.055, -0.075, -0.045, -0.005);
                    moonShape.bezierCurveTo(-0.035, 0.065, 0.025, 0.105, 0.105, 0.12);
                    const moon = new THREE.Mesh(new THREE.ShapeGeometry(moonShape, 24),
                        new THREE.MeshStandardMaterial({ color: 0xdce3e8, metalness: 0.42, roughness: 0.38, side: THREE.DoubleSide }));
                    moon.rotation.x = -Math.PI / 2;
                    moon.position.set(0.02, 0.028, 0.015);
                    moon.name = "moon-glint";
                    recordGroup.add(moon);
                    const glintMat = new THREE.MeshBasicMaterial({ color: 0xe7f4ff, transparent: true, opacity: 0.65, depthWrite: false });
                    for (let n = 0; n < 3; n++) { const glint = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), glintMat.clone()); glint.position.set(-0.25 + n * 0.24, 0.035, 0.12 + (n % 2) * 0.12); glint.name = "moon-glint-sparkle"; glint.userData.sparklePhase = n * 2.1 + Math.random(); recordGroup.add(glint); }
                    // 盤面の外側に細密な溝を追加。反射は控えめにして黒い盤面を保つ
                    const grooveMat = new THREE.MeshStandardMaterial({ color: 0x343943, roughness: 0.28, metalness: 0.62 });
                    for (let groove = 0; groove < 18; groove++) {
                        const radius = 0.205 + groove * 0.012;
                        const line = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0017, 4, 96), grooveMat);
                        line.rotation.x = Math.PI / 2;
                        line.position.y = 0.0135;
                        line.name = "fine-vinyl-groove";
                        recordGroup.add(line);
                    }
                    const labelStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.025, 0), new THREE.MeshStandardMaterial({ color: 0xe2d5b6, metalness: 0.55, roughness: 0.32 }));
                    labelStar.position.set(-0.105, 0.027, -0.085);
                    labelStar.name = "record-label-star";
                    recordGroup.add(labelStar);
                }
                recordGroup.scale.set(2.0, 2.0, 2.0);
                recordGroup.position.x = (Math.random() - 0.5) * 300;
                recordGroup.position.z = (Math.random() - 0.5) * 200 - 20;
                if (isRareRecord) recordGroup.position.set((Math.random() - 0.5) * 42, 0, -10 - Math.random() * 24);
                recordGroup.position.y = 0;
                
                recordGroup.userData = {
                    baseSpeedX: -0.01 + (Math.random() - 0.5) * 0.005,
                    baseSpeedZ: 0.015 + (Math.random() - 0.5) * 0.01,
                    vx: 0, vz: 0,
                    baseRotSpeed: (Math.random() - 0.5) * 0.02, 
                    rotSpeed: 0,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.02 + Math.random() * 0.02,
                    isBottle: false,
                    isRecord: true,
                    isRareRecord: isRareRecord
                };
                scene.add(recordGroup);
                floaters.push(recordGroup);
            }

            const rareGlassBallIndex = glassBallCount > 0 ? Math.floor(Math.random() * glassBallCount) : -1;
            for(let i = 0; i < glassBallCount; i++) {
                const ballGroup = new THREE.Group();
                
                // ガラス玉を見つけやすいように、少し明るく、ほんのり発光（反射）させる
                const glassMat = new THREE.MeshPhysicalMaterial({
                    color: 0x88ccff, transmission: 0.9, opacity: 0.9, transparent: true, 
                    roughness: 0.1, metalness: 0.2, emissive: 0x002255, emissiveIntensity: 0.8
                });
                const glassGeo = new THREE.SphereGeometry(0.35, 16, 16);
                const glassMesh = new THREE.Mesh(glassGeo, glassMat);
                ballGroup.add(glassMesh);
                
                const ropeMat = new THREE.MeshStandardMaterial({
                    color: 0x8b5a2b, roughness: 1.0, flatShading: true
                });
                for(let r=0; r<4; r++) {
                    const ropeGeo = new THREE.TorusGeometry(0.355, 0.015, 4, 16);
                    const rope = new THREE.Mesh(ropeGeo, ropeMat);
                    rope.rotation.y = (Math.PI / 4) * r;
                    ballGroup.add(rope);
                }
                const ropeGeoH = new THREE.TorusGeometry(0.355, 0.015, 4, 16);
                const ropeH = new THREE.Mesh(ropeGeoH, ropeMat);
                ropeH.rotation.x = Math.PI / 2;
                ballGroup.add(ropeH);

                const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 8), ropeMat);
                knot.position.y = 0.35;
                ballGroup.add(knot);

                const isRareGlassBall = i === rareGlassBallIndex;
                if (isRareGlassBall) {
                    const rareRingMat = new THREE.MeshStandardMaterial({ color: 0xd9bd83, metalness: 0.72, roughness: 0.28, emissive: 0x493316, emissiveIntensity: 0.16 });
                    const rareRing = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.018, 8, 48), rareRingMat);
                    rareRing.rotation.x = Math.PI / 2;
                    rareRing.position.y = 0.02;
                    rareRing.name = "starlit-ring";
                    ballGroup.add(rareRing);
                    const rareCore = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffe8b0 }));
                    rareCore.position.set(0.12, 0.31, 0.12);
                    rareCore.name = "starlit-core";
                    ballGroup.add(rareCore);
                    // 星のきらめき：ガラス玉の周囲に小さな星形の光を配置
                    const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffedbd, transparent: true, opacity: 0.72, depthWrite: false });
                    const sparklePositions = [[-0.25, 0.18, 0.22], [0.24, -0.12, 0.2], [0.02, 0.36, -0.2]];
                    sparklePositions.forEach((p, sparkleIndex) => {
                        const sparkle = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), sparkleMat.clone());
                        sparkle.position.set(p[0], p[1], p[2]);
                        sparkle.name = "starlit-sparkle";
                        sparkle.userData.sparklePhase = sparkleIndex * 2.1 + Math.random() * 1.2;
                        sparkle.userData.baseSparkleScale = 0.75 + Math.random() * 0.35;
                        ballGroup.add(sparkle);
                    });
                    const innerOrbit = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.004, 5, 48), new THREE.MeshStandardMaterial({ color: 0xd6c59a, metalness: 0.62, roughness: 0.34, transparent: true, opacity: 0.68 }));
                    innerOrbit.rotation.set(0.72, 0.35, 0.2);
                    innerOrbit.name = "inner-starlight-orbit";
                    ballGroup.add(innerOrbit);
                    const bubbleMat = new THREE.MeshPhysicalMaterial({ color: 0xccecff, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.05 });
                    [[-0.12,0.08,-0.18],[0.18,-0.04,-0.12],[-0.04,-0.2,0.12],[0.16,0.18,-0.08]].forEach((p, bubbleIndex) => {
                        const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.018 + (bubbleIndex % 2) * 0.008, 8, 8), bubbleMat);
                        bubble.position.set(p[0], p[1], p[2]);
                        bubble.name = "trapped-glass-bubble";
                        ballGroup.add(bubble);
                    });
                }

                // サイズも少しだけ大きくして見つけやすく
                ballGroup.scale.set(2.2, 2.2, 2.2);
                ballGroup.position.x = (Math.random() - 0.5) * 300;
                ballGroup.position.z = (Math.random() - 0.5) * 200 - 20;
                if (isRareGlassBall) ballGroup.position.set((Math.random() - 0.5) * 42, 0, -10 - Math.random() * 24);
                ballGroup.position.y = 0;
                
                ballGroup.userData = {
                    baseSpeedX: -0.01 + (Math.random() - 0.5) * 0.005,
                    baseSpeedZ: 0.015 + (Math.random() - 0.5) * 0.01,
                    vx: 0, vz: 0,
                    baseRotSpeed: (Math.random() - 0.5) * 0.02, 
                    rotSpeed: 0,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.04 + Math.random() * 0.02,
                    isBottle: false,
                    isGlassBall: true,
                    isRareGlassBall: isRareGlassBall
                };
                scene.add(ballGroup);
                floaters.push(ballGroup);
            }

            // 小さな木製の船：素朴な帆船を少数だけ漂わせる
            const rareBoatIndex = boatCount > 0 ? Math.floor(Math.random() * boatCount) : -1;
            for (let i = 0; i < boatCount; i++) {
                const boat = createBoatModel(1.12, Math.floor(Math.random() * 5));
                const isRareBoat = i === rareBoatIndex;
                if (isRareBoat) {
                    const sailStarMat = new THREE.MeshBasicMaterial({ color: 0xf2dfad, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
                    const starShape = new THREE.Shape();
                    for (let p = 0; p < 10; p++) {
                        const angle = Math.PI / 2 + p * Math.PI / 5;
                        const radius = p % 2 === 0 ? 0.14 : 0.062;
                        const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
                        if (p === 0) starShape.moveTo(x, y); else starShape.lineTo(x, y);
                    }
                    starShape.closePath();
                    // 帆の両面に、それぞれ外側を向いた五芒星を貼り付ける
                    const starGeometry = new THREE.ShapeGeometry(starShape);
                    const sailStarFront = new THREE.Mesh(starGeometry, sailStarMat);
                    sailStarFront.position.set(0.16, 0.92, 0.028);
                    sailStarFront.name = "sail-constellation-front";
                    sailStarFront.userData.sparklePhase = Math.random() * 6;
                    boat.add(sailStarFront);
                    const sailStarBack = new THREE.Mesh(starGeometry.clone(), sailStarMat.clone());
                    sailStarBack.position.set(0.16, 0.92, -0.028);
                    sailStarBack.rotation.y = Math.PI;
                    sailStarBack.name = "sail-constellation-back";
                    sailStarBack.userData.sparklePhase = sailStarFront.userData.sparklePhase;
                    boat.add(sailStarBack);

                    // 船尾は船体の平らな後端（モデル座標 x=-1.25）。
                    // そこへ外側を向けて、貝殻をかたどった真鍮の飾りを固定する。
                    const sternOrnament = new THREE.Group();
                    const shellShape = new THREE.Shape();
                    shellShape.moveTo(0, -0.14);
                    shellShape.bezierCurveTo(-0.12, -0.06, -0.16, 0.08, -0.11, 0.14);
                    shellShape.bezierCurveTo(-0.06, 0.19, -0.025, 0.14, 0, 0.17);
                    shellShape.bezierCurveTo(0.025, 0.14, 0.06, 0.19, 0.11, 0.14);
                    shellShape.bezierCurveTo(0.16, 0.08, 0.12, -0.06, 0, -0.14);
                    const shellPlate = new THREE.Mesh(
                        new THREE.ShapeGeometry(shellShape, 16),
                        new THREE.MeshStandardMaterial({ color: 0xb99459, metalness: 0.58, roughness: 0.48, side: THREE.DoubleSide })
                    );
                    sternOrnament.add(shellPlate);
                    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0xe0c58e, metalness: 0.52, roughness: 0.42 });
                    for (let ridge = -2; ridge <= 2; ridge++) {
                        const x = ridge * 0.043;
                        const ridgeCurve = new THREE.QuadraticBezierCurve3(
                            new THREE.Vector3(0, -0.105, 0.008),
                            new THREE.Vector3(x * 0.55, 0.015, 0.012),
                            new THREE.Vector3(x, 0.125, 0.008)
                        );
                        sternOrnament.add(new THREE.Mesh(
                            new THREE.TubeGeometry(ridgeCurve, 10, 0.0045, 5, false), ridgeMat
                        ));
                    }
                    const shellPearl = new THREE.Mesh(
                        new THREE.SphereGeometry(0.026, 12, 8),
                        new THREE.MeshStandardMaterial({ color: 0xf0e6cf, metalness: 0.12, roughness: 0.3 })
                    );
                    shellPearl.position.set(0, 0.045, 0.018);
                    sternOrnament.add(shellPearl);
                    sternOrnament.position.set(-1.245, 0.02, 0);
                    sternOrnament.scale.setScalar(0.78);
                    sternOrnament.rotation.y = -Math.PI / 2;
                    sternOrnament.name = "stern-shell-ornament";
                    boat.add(sternOrnament);
                    // 船体の木目を細い曲線で表現。船の輪郭を変えず、表面だけを豊かにする
                    const grainMat = new THREE.MeshStandardMaterial({ color: 0xb18a5e, roughness: 0.92, transparent: true, opacity: 0.52 });
                    for (let grain = -2; grain <= 2; grain++) {
                        const z = grain * 0.105;
                        const curve = new THREE.QuadraticBezierCurve3(
                            new THREE.Vector3(-0.92, 0.105, z),
                            new THREE.Vector3(-0.12, 0.12, z * 0.92),
                            new THREE.Vector3(0.92, 0.105, z * 0.72)
                        );
                        boat.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.006, 5, false), grainMat));
                    }
                    // 帆の縁に控えめな縫い目を並べる
                    const stitchMat = new THREE.MeshStandardMaterial({ color: 0xb9a98c, roughness: 0.96, side: THREE.DoubleSide });
                    for (let stitch = 0; stitch < 9; stitch++) {
                        const y = 0.22 + stitch * 0.14;
                        const seam = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), stitchMat);
                        seam.position.set(-0.145 + stitch * 0.003, y, 0.062);
                        boat.add(seam);
                    }
                }
                boat.position.set((Math.random() - 0.5) * 300, 0, (Math.random() - 0.5) * 200 - 20);
                if (isRareBoat) boat.position.set((Math.random() - 0.5) * 42, 0, -10 - Math.random() * 24);
                boat.rotation.y = Math.random() * Math.PI * 2;
                boat.userData = {
                    baseSpeedX: -0.008 - Math.random() * 0.006,
                    baseSpeedZ: 0.012 + (Math.random() - 0.5) * 0.006,
                    vx: 0, vz: 0,
                    baseRotSpeed: (Math.random() - 0.5) * 0.002,
                    rotSpeed: 0,
                    phase: Math.random() * Math.PI * 2,
                    bobHeight: 0.035 + Math.random() * 0.02,
                    isBottle: false,
                    isBoat: true,
                    isRareBoat: isRareBoat
                };
                scene.add(boat);
                floaters.push(boat);
            }

            // 実際のモデル寸法から衝突半径を求める（種類ごとの拡大率も反映）
            floaters.forEach(f => {
                // 見た目の長軸・短軸を親グループのローカル向きで測り、
                // 回転後も形状に沿った楕円衝突判定に使う。
                const originalRotationY = f.rotation.y;
                f.rotation.y = 0;
                f.updateMatrixWorld(true);
                const localBounds = new THREE.Box3().setFromObject(f);
                const localSize = localBounds.getSize(new THREE.Vector3());
                f.rotation.y = originalRotationY;
                f.updateMatrixWorld(true);
                const bounds = new THREE.Box3().setFromObject(f);
                const size = bounds.getSize(new THREE.Vector3());
                const boundsCenter = bounds.getCenter(new THREE.Vector3());
                f.userData.collisionHalfLength = Math.max(localSize.x, localSize.z) * 0.5 + 0.16;
                f.userData.collisionHalfWidth = Math.min(localSize.x, localSize.z) * 0.5 + 0.16;
                f.userData.collisionHalfHeight = size.y * 0.5 + 0.12;
                f.userData.collisionCenterY = boundsCenter.y - f.position.y;
                f.userData.collisionRadius = Math.max(size.x, size.z) * 0.46 + 0.28;
                f.userData.tapHitRadius = Math.max(size.x, size.y, size.z) * 0.52 + 0.35;
                f.userData.tapHitCenterY = f.userData.collisionCenterY;
            });
        }
