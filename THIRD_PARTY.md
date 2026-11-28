# 출처 · 라이선스

| 항목 | 출처 | 라이선스 |
|---|---|---|
| onnxruntime-web 1.31.1 (`vendor/ort/`) | Microsoft, https://github.com/microsoft/onnxruntime | MIT |
| **거탐 합친 모델** (`models/lie_all_int8.onnx`, 알리미가 기본으로 씀) | 아래 기본 모델 + 새 유형 모델을 `tools/merge_models.py` 로 파일 하나로 합친 것 (거탐 8종류) | 각 부분의 출처를 따름 |
| 거탐 기본 모델 (`models/lie_int8.onnx`) | github.com/jaeyoon492/lie-detect-yolo 의 YOLOv8m 학습 가중치를 ONNX(int8)로 변환 | 라이선스 표시 없음 (Ultralytics AGPL-3.0 계열). 개인끼리만 쓰고 공개 배포하지 않기 |
| 거탐 새 유형 모델 (`models/lie_new_int8.onnx`) | 데이터: Roboflow Universe "Lie detector alram" (작성자 test, https://universe.roboflow.com/test-nuj3r/lie-detector-alram) 4,159장 · 학습: Ultralytics YOLOv8n | 데이터 CC BY 4.0, 학습 도구 AGPL-3.0 |
| 우리 모델 (`models/lie_n_int8.onnx`, 업데이트로 받음) | 이 알리미로 모은 화면 + 공개 데이터로 직접 학습 · Ultralytics YOLOv8n | 학습 도구 AGPL-3.0 |

- 이 알리미 코드는 전부 이 폴더 안에 그대로 들어 있어요 (AGPL-3.0 의 소스 공개 조건).
- 개인용 비공식 도구예요. 넥슨과 관계없고, 사용에 따른 책임은 본인에게 있어요.
