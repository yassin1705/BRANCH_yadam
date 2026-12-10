
import json
import numpy as np
from ultralytics import YOLO


class DamageCostEstimator:

    def __init__(
        self,
        model_path,
        repair_prices=None,
        confidence_threshold=0.25
    ):
        self.model = YOLO(model_path)
        self.confidence_threshold = confidence_threshold

        self.repair_prices = repair_prices or {
            "dent": 800,
            "scratch": 500,
            "crack": 1200,
            "glass shatter": 1800,
            "lamp broken": 1500,
            "tire flat": 400
        }

        self.class_names = self.model.names

    def evaluate(self, images):

        damages = {
            name: 0 for name in self.repair_prices
        }

        detected_instances = {
            name: 0 for name in self.repair_prices
        }

        # Chaque image est un tableau NumPy (OpenCV)
        for image in images:

            if not isinstance(image, np.ndarray):
                raise TypeError(
                    "Chaque image doit être un numpy.ndarray"
                )

            results = self.model.predict(
                source=image,
                conf=self.confidence_threshold,
                verbose=False
            )

            for result in results:

                if result.boxes is None:
                    continue

                for box in result.boxes:

                    class_id = int(box.cls.item())
                    class_name = self.class_names[class_id]

                    if class_name not in damages:
                        continue

                    damages[class_name] = 1
                    detected_instances[class_name] += 1

        costs = {
            damage: self.repair_prices[damage] if exists else 0
            for damage, exists in damages.items()
        }

        return {
            "damages": damages,
            "estimated_costs_dh": costs,
            "total_estimated_cost_dh": sum(costs.values()),
            "details": {
                "number_of_images": len(images),
                "detected_instances": detected_instances
            }
        }

    def evaluate_to_json(self, images, output_path=None):

        result = self.evaluate(images)

        json_result = json.dumps(
            result,
            indent=4,
            ensure_ascii=False
        )

        if output_path:
            with open(output_path, "w", encoding="utf-8") as file:
                file.write(json_result)

        return json_result
