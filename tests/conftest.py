import pytest

from app.db.session import Base
from tests.db_utils import test_engine


@pytest.fixture(autouse=True)
def reset_database():
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)