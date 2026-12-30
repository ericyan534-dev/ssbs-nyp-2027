"""Render fixed practice photographs from Indie Quest LTD's Jindu model. Run with bpy 5.3."""
import bpy, math, os, sys, json, time
from pathlib import Path

bpy.ops.wm.open_mainfile(filepath=os.path.abspath('campus.blend'),load_ui=False,use_scripts=False)
s=bpy.context.scene
camera=bpy.data.cameras.new("Campus Hunt")
obj=bpy.data.objects.new("Practice still",camera)
s.collection.objects.link(obj)
s.timeline_markers.clear()
s.camera=obj
camera.type="PERSP"
camera.sensor_width=36
camera.lens=16
# Match each previous starting view, with the doors and signs in frame.
headings={"2F":.718,"B1":.293,"3F":.316}
camera.clip_start=.03
draft=os.environ.get("PREVIEW")=="1"
s.render.resolution_percentage=25 if draft else 100
s.render.resolution_x=1600
s.render.resolution_y=1200
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGB'
s.render.image_settings.color_depth='8'
s.render.use_stamp=False
s.render.use_compositing=False
s.render.threads_mode="FIXED"
s.render.threads=6
s.cycles.device="CPU"
s.cycles.samples=2 if draft else 8
s.cycles.use_denoising=True
s.cycles.max_bounces=6
s.cycles.transparent_max_bounces=8
s.cycles.sample_clamp_indirect=5
s.cycles.use_adaptive_sampling=False
# Three practice camera positions, metres in the model's original world coordinates.
locations={
 "B1":(1.5,-8.2,-2.165),
 "2F":(-44.94,16.497,5.39),
 "3F":(50.18,12.62,9.09),
}
Path("cameras.json").write_text(json.dumps(locations))
for level in sys.argv[1:] or locations.keys():
    obj.location=locations[level]
    obj.rotation_euler=(math.pi/2,0,(.5-headings[level])*math.tau)
    prefix="preview" if draft else "still"
    s.render.filepath=os.path.abspath(f"{prefix}-{level}.png")
    start=time.time()
    bpy.ops.render.render(write_still=True)
    print(level,time.time()-start,flush=True)
