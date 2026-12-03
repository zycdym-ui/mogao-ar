export function boostType(material, strength=1){
  const prior=material.onBeforeCompile;
  const cache=material.customProgramCacheKey();
  material.onBeforeCompile=shader=>{
    prior.call(material,shader);
    shader.uniforms.inkStrength={value:strength};
    shader.vertexShader='varying vec2 vInk;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvInk=uv;');
    shader.fragmentShader='uniform float inkStrength; varying vec2 vInk;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`#include <map_fragment>
        vec2 inkStep=vec2(.0018,.0035)*inkStrength;
        float ink=max(max(texture2D(map,vInk+vec2(inkStep.x,0.0)).a,
                          texture2D(map,vInk-vec2(inkStep.x,0.0)).a),
                      max(texture2D(map,vInk+vec2(0.0,inkStep.y)).a,
                          texture2D(map,vInk-vec2(0.0,inkStep.y)).a));
        float nearInk=ink*opacity*.66;
        float edge=clamp(nearInk-diffuseColor.a,0.0,1.0);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.0,.83,.63),edge/max(.0001,nearInk));
        diffuseColor.a=max(diffuseColor.a,nearInk);`
    );
  };
  material.customProgramCacheKey=()=>cache+'-readable-ink';
}
