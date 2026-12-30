"""Render horizontal 360° clues from Indie Quest LTD's Jindu model. Run with bpy 5.3."""
import bpy, math, os, sys, json, time
from pathlib import Path

bpy.ops.wm.open_mainfile(filepath=os.path.abspath('campus.blend'),load_ui=False,use_scripts=False)
s=bpy.context.scene
camera=bpy.data.cameras.new("Campus Hunt")
obj=bpy.data.objects.new("Look around",camera)
s.collection.objects.link(obj)
s.timeline_markers.clear()
s.camera=obj
obj.rotation_euler=(math.pi/2,0,0)
camera.type="PANO"
camera.panorama_type="EQUIRECTANGULAR"
camera.latitude_min=-math.pi/4
camera.latitude_max=math.pi/4
camera.clip_start=.03
s.render.resolution_percentage=100
s.render.resolution_x=2560
s.render.resolution_y=640
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGB'
s.render.image_settings.color_depth='8'
s.render.use_stamp=False
s.render.use_compositing=False
s.render.threads_mode="FIXED"
s.render.threads=6
s.cycles.device="CPU"
s.cycles.samples=5
s.cycles.use_denoising=True
s.cycles.max_bounces=6
s.cycles.transparent_max_bounces=8
s.cycles.sample_clamp_indirect=5
s.cycles.use_adaptive_sampling=False
# Six distinct camera positions, metres in the model's original world coordinates.
locations={
  "5F":(0,3,16.79),
  "4F":(21.5,-16.45,13),
  "2F":(-30.86,22.45,5.39),
  "B1":(-21.41,21.79,-2.19),
  "1F":(50.41,-14.18,1.559),
  "3F":(13.98,17.177,9.02),
}
Path("cameras.json").write_text(json.dumps(locations))
for level in sys.argv[1:] or locations.keys():
    obj.location=locations[level]
    s.render.filepath=os.path.abspath(f"pano-{level}.png")
    start=time.time()
    bpy.ops.render.render(write_still=True)
    print(level,time.time()-start,flush=True)
