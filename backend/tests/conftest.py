from pathlib import Path

import pandas as pd
import pytest

from backend.generate_demo_data import DEFAULT_SNAPSHOT, write_csv
from backend.model import Model, train_model
from backend.uploads import csv_input


@pytest.fixture(scope="session")
def demo_csv(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("customers") / "demo.csv"
    write_csv(path, 600, 42, DEFAULT_SNAPSHOT)
    return path


@pytest.fixture(scope="session")
def engagement_records(demo_csv: Path) -> pd.DataFrame:
    return csv_input(demo_csv.read_bytes()).records


@pytest.fixture(scope="session")
def engagement_model(engagement_records: pd.DataFrame) -> Model:
    return train_model(engagement_records, "portfolio", "engagement")
