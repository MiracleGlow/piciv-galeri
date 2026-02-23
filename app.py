import os
from flask import Flask, render_template, send_from_directory, abort

app = Flask(__name__)

# Tentukan path folder karya kamu
WORKS_DIR = os.path.join(os.getcwd(), 'works')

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

if __name__ == '__main__':
    app.run(debug=True, port=5000)