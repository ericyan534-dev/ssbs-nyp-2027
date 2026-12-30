"""Generate georeferenced plans and 3D cutaways. Credit: Indie Quest LTD."""
from pathlib import Path
import bpy, os, math, sys
from mathutils import Vector

bpy.ops.wm.open_mainfile(filepath=os.path.abspath('campus.blend'),load_ui=False,use_scripts=False)
s=bpy.context.scene
s.timeline_markers.clear()
camera=bpy.data.cameras.new("Campus Hunt")
obj=bpy.data.objects.new("Floor survey",camera)
s.collection.objects.link(obj)
s.camera=obj
camera.type="ORTHO"
camera.clip_end=350
s.render.resolution_percentage=100
s.render.resolution_x=1792
s.render.resolution_y=1088
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.color_depth='8'
s.render.film_transparent=True
s.render.use_stamp=False
s.render.use_compositing=False
s.render.threads_mode="FIXED"
s.render.threads=5
s.cycles.device="CPU"
s.cycles.samples=5
s.cycles.use_denoising=True
s.cycles.max_bounces=4
s.cycles.sample_clamp_indirect=4
s.cycles.use_adaptive_sampling=False
s.view_settings.exposure=0.1
for light in [o for o in s.objects if o.type=="LIGHT"]:
    if light.data.type!="SUN":light.hide_render=True
for c in s.collection.children:
    if c.name[:2] in ['01','10','11','12']: c.hide_render=True
for c in bpy.data.collections:
    if '照明' in c.name:c.hide_render=True
floors=['B1','1F','2F','3F','4F','5F']
for level in sys.argv[1:] or floors:
    for c in s.collection.children:
        if c.name[:2] in ['08','09']:c.hide_render=level!='B1'
        elif c.name[:2] in ['02','03','04','05','06','07']:c.hide_render=level not in c.name
    z=(floors.index(level)-1)*3.8
    for mode,tilt,yaw,width in [('plan',0,0,112),('view',42,10,120)]:
        obj.rotation_euler=(math.radians(tilt),0,math.radians(yaw))
        obj.location=Vector((0,0,z))+obj.rotation_euler.to_matrix()@Vector((0,0,180))
        camera.ortho_scale=width
        s.render.filepath=os.path.abspath(f"{mode}-{level}.png")
        bpy.ops.render.render(write_still=True)
