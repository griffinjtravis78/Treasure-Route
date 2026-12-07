"""Lay each narration clip at its scene's start, encode the walkthrough to MP4 and grab a poster frame.
Usage: python3 scripts/video/mix.py <course> <out-name> <poster-second>"""
import json, subprocess, sys
name, out, poster_at = sys.argv[1], sys.argv[2], float(sys.argv[3])
work = f'/home/claude/video/{name}'
log = json.load(open(f'{work}/timeline.json'))
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{work}/walkthrough.webm']
for sid, _ in log: cmd += ['-i', f'{work}/{sid}.wav']
parts = [f'[{i + 1}:a]adelay={int((t + .25) * 1000)}|{int((t + .25) * 1000)}[a{i}]' for i, (_, t) in enumerate(log)]
mix = ';'.join(parts) + ';' + ''.join(f'[a{i}]' for i in range(len(log))) + f'amix=inputs={len(log)}:normalize=0[aout]'
cmd += ['-filter_complex', mix, '-map', '0:v', '-map', '[aout]', '-c:v', 'libx264', '-crf', '27', '-preset', 'veryfast', '-tune', 'stillimage',
        '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-movflags', '+faststart', '-shortest', f'{work}/{out}.tmp.mp4']
subprocess.run(cmd, check=True)
subprocess.run(['mv', f'{work}/{out}.tmp.mp4', f'{work}/{out}.mp4'], check=True)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', str(poster_at), '-i', f'{work}/{out}.mp4', '-frames:v', '1', '-q:v', '4', f'{work}/{out}-poster.jpg'], check=True)
print(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,size', '-of', 'csv=p=0', f'{work}/{out}.mp4'], capture_output=True, text=True).stdout.strip())
