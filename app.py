import os
from flask import Flask, render_template, send_from_directory, abort, make_response, jsonify

app = Flask(__name__)

# Tentukan path folder karya kamu
WORKS_DIR = os.path.join(os.getcwd(), 'works')
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static')

def get_allowed_images(folder_path):
    extensions = ('.png', '.jpg', '.jpeg', '.gif', '.webp')
    return [f for f in sorted(os.listdir(folder_path)) if f.lower().endswith(extensions)]

@app.route('/')
def index():
    # Mengambil daftar folder (sebagai "karya")
    work_folders = [d for d in os.listdir(WORKS_DIR) if os.path.isdir(os.path.join(WORKS_DIR, d))]
    
    works_data = []
    for folder in work_folders:
        images = get_allowed_images(os.path.join(WORKS_DIR, folder))
        if images:
            # Menggunakan gambar pertama sebagai cover
            works_data.append({
                'title': folder,
                'cover': images[0]
            })
            
    return render_template('index.html', works=works_data)

@app.route('/work/<work_title>')
def work_detail(work_title):
    work_path = os.path.join(WORKS_DIR, work_title)
    if not os.path.exists(work_path):
        abort(404)
        
    images = get_allowed_images(work_path)
    return render_template('detail.html', title=work_title, images=images)

# Route khusus untuk menyajikan file gambar dari folder 'works'
@app.route('/images/<path:filename>')
def serve_image(filename):
    return send_from_directory(WORKS_DIR, filename)

# --- API Routes ---

@app.route('/api/work/<work_title>/images')
def api_work_images(work_title):
    """Return JSON list of image URLs for a given work (used by SW for selective caching)."""
    work_path = os.path.join(WORKS_DIR, work_title)
    if not os.path.exists(work_path):
        return jsonify({'error': 'Not found'}), 404
    
    images = get_allowed_images(work_path)
    urls = [f'/images/{work_title}/{img}' for img in images]
    return jsonify({'title': work_title, 'images': urls})

# --- PWA Routes ---

@app.route('/sw.js')
def service_worker():
    """Serve Service Worker from root scope so it can control all pages."""
    response = make_response(send_from_directory(STATIC_DIR, 'sw.js'))
    response.headers['Content-Type'] = 'application/javascript'
    response.headers['Service-Worker-Allowed'] = '/'
    response.headers['Cache-Control'] = 'no-cache'
    return response

@app.route('/manifest.json')
def manifest():
    """Serve PWA manifest from root."""
    return send_from_directory(STATIC_DIR, 'manifest.json')

@app.route('/offline')
def offline():
    """Offline fallback page."""
    return send_from_directory(STATIC_DIR, 'offline.html')

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)