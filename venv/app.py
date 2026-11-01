from flask import Flask, render_template, request, redirect, url_for
import csv
import os
from datetime import datetime

# Get absolute path of the project directory
basedir = os.path.abspath(os.path.dirname(__file__))
template_dir = os.path.join(basedir, 'templates')
static_dir = os.path.join(basedir, 'static')
data_dir = os.path.join(basedir, 'data')

# Auto-create necessary folders if they are missing
os.makedirs(template_dir, exist_ok=True)
os.makedirs(static_dir, exist_ok=True)
os.makedirs(data_dir, exist_ok=True)

# Auto-create CSV database if missing
csv_path = os.path.join(data_dir, 'waste_logs.csv')
if not os.path.exists(csv_path):
    with open(csv_path, mode='w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['Request_ID', 'Facility_Name', 'Waste_Category', 'Weight_kg', 'Status', 'Timestamp'])

# Auto-create index.html template with Action Buttons & Segregation Guidelines Card
html_path = os.path.join(template_dir, 'index.html')
with open(html_path, mode='w', encoding='utf-8') as f:
    f.write('''<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Sustainabytes - Smart Medical Waste Logistics</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8f9fa; color: #333; margin: 0; padding: 20px; }
        .container { max-width: 1100px; margin: 0 auto; background: #ffffff; padding: 30px; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); }
        h1 { color: #004085; font-size: 26px; margin-bottom: 5px; }
        .subtitle { color: #6c757d; font-size: 14px; margin-bottom: 25px; }
        .grid { display: grid; grid-template-columns: 2fr 1fr; gap: 20px; margin-bottom: 30px; }
        @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
        .card { background: #eef5ff; padding: 20px; border-radius: 8px; border-left: 5px solid #0056b3; }
        .info-card { background: #e8f8f5; padding: 20px; border-radius: 8px; border-left: 5px solid #27ae60; }
        form { display: flex; flex-direction: column; gap: 12px; }
        input, select { padding: 10px; border: 1px solid #ced4da; border-radius: 4px; font-size: 14px; }
        button.submit-btn { padding: 10px; background-color: #0056b3; color: white; border: none; border-radius: 4px; font-weight: bold; cursor: pointer; }
        button.submit-btn:hover { background-color: #004085; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; background: white; }
        th, td { padding: 12px; text-align: left; border-bottom: 1px solid #dee2e6; font-size: 14px; }
        th { background-color: #f1f3f5; color: #495057; }
        .badge-pending { background: #fff3cd; color: #856404; padding: 5px 10px; border-radius: 12px; font-size: 12px; font-weight: bold; }
        .badge-collected { background: #d4edda; color: #155724; padding: 5px 10px; border-radius: 12px; font-size: 12px; font-weight: bold; }
        .action-btn { padding: 6px 12px; background: #27ae60; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px; text-decoration: none; display: inline-block; }
        .action-btn:hover { background: #219653; }
    </style>
</head>
<body>
    <div class="container">
        <h1>Smart Mobile Medical-Waste Collection & Segregation System</h1>
        <div class="subtitle">Sustainabytes Milestone | Autodesk Design Challenge (SDG 3, 12)[cite: 1]</div>
        
        <div class="grid">
            <div class="card">
                <h2>Log New Waste Pickup</h2>
                <form action="/log_waste" method="POST">
                    <input type="text" name="facility_name" placeholder="Clinic / Hospital Name" required>
                    <select name="waste_category" required>
                        <option value="" disabled selected>Select Waste Category</option>
                        <option value="Yellow (Infectious)">Yellow (Infectious)</option>
                        <option value="Red (Recyclable Contaminated)">Red (Recyclable Contaminated)</option>
                        <option value="Blue (Glassware)">Blue (Glassware)</option>
                        <option value="White (Sharps)">White (Sharps)</option>
                    </select>
                    <input type="number" step="0.1" name="weight" placeholder="Weight (kg)" required>
                    <button type="submit" class="submit-btn">Submit Dispatch Request</button>
                </form>
            </div>

            <div class="info-card">
                <h2>Circular Economy & Co-Benefits</h2>
                <p style="font-size: 13px; line-height: 1.5; color: #2c3e50;">
                    <strong>Autodesk Integration:</strong> Optimizes waste segregation routes to ensure proper hazardous treatment and maximize recycling potential.<br><br>
                    <strong>SDG Targets:</strong><br>
                    • <strong>SDG 3:</strong> Good Health & Well-being[cite: 1]<br>
                    • <strong>SDG 12:</strong> Responsible Consumption & Production[cite: 1]
                </p>
            </div>
        </div>

        <div>
            <h2>Active Fleet Dispatch Queue</h2>
            <table>
                <thead>
                    <tr>
                        <th>ID</th>
                        <th>Facility</th>
                        <th>Category</th>
                        <th>Weight (kg)</th>
                        <th>Status</th>
                        <th>Logged At</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    {% for log in logs %}
                    <tr>
                        <td>{{ log.Request_ID }}</td>
                        <td>{{ log.Facility_Name }}</td>
                        <td>{{ log.Waste_Category }}</td>
                        <td>{{ log.Weight_kg }}</td>
                        <td>
                            {% if log.Status == 'Pending Pickup' %}
                                <span class="badge-pending">{{ log.Status }}</span>
                            {% else %}
                                <span class="badge-collected">{{ log.Status }}</span>
                            {% endif %}
                        </td>
                        <td>{{ log.Timestamp }}</td>
                        <td>
                            {% if log.Status == 'Pending Pickup' %}
                                <a href="/update_status/{{ log.Request_ID }}" class="action-btn">Mark Collected</a>
                            {% else %}
                                <span style="color: #6c757d; font-size: 12px;">Completed</span>
                            {% endif %}
                        </td>
                    </tr>
                    {% else %}
                    <tr>
                        <td colspan="7" style="text-align: center; color: #6c757d; padding: 20px;">No active requests. Fleet is on standby.</td>
                    </tr>
                    {% endfor %}
                </tbody>
            </table>
        </div>
    </div>
</body>
</html>''')

app = Flask(__name__, template_folder=template_dir, static_folder=static_dir)
CSV_FILE_PATH = csv_path

def get_waste_logs():
    logs = []
    if os.path.exists(CSV_FILE_PATH):
        with open(CSV_FILE_PATH, mode='r') as file:
            csv_reader = csv.DictReader(file)
            for row in csv_reader:
                logs.append(row)
    return logs

@app.route('/')
def dashboard():
    logs = get_waste_logs()
    return render_template('index.html', logs=logs)

@app.route('/log_waste', methods=['POST'])
def log_waste():
    facility_name = request.form.get('facility_name')
    waste_category = request.form.get('waste_category')
    weight = request.form.get('weight')
    
    request_id = f"REQ-{int(datetime.now().timestamp())}"
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M")
    
    new_log = [request_id, facility_name, waste_category, weight, "Pending Pickup", timestamp]
    
    with open(CSV_FILE_PATH, mode='a', newline='') as file:
        writer = csv.writer(file)
        writer.writerow(new_log)
        
    return redirect(url_for('dashboard'))

@app.route('/update_status/<request_id>')
def update_status(request_id):
    logs = []
    if os.path.exists(CSV_FILE_PATH):
        with open(CSV_FILE_PATH, mode='r') as file:
            csv_reader = csv.DictReader(file)
            fieldnames = csv_reader.fieldnames
            for row in csv_reader:
                if row['Request_ID'] == request_id:
                    row['Status'] = 'Collected & Segregated'
                logs.append(row)
                
        with open(CSV_FILE_PATH, mode='w', newline='') as file:
            writer = csv.DictWriter(file, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(logs)
            
    return redirect(url_for('dashboard'))

if __name__ == '__main__':
    app.run(debug=True)