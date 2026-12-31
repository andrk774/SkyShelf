"""Wire format shared with SkyShelf's CSV exporter."""
from hashlib import sha256
from math import asin, cos, radians, sin, sqrt
from typing import Annotated

import rfc8785
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100,
                                        pattern=r'^[^\x00-\x1f\x7f]+$')]
CSV_HEADER = (b'timestamp_ms,lat,lon,altitude_m,speed_m_s,battery_pct,voltage_v,'
              b'temp_c,satellites,pitch_deg\r\n')


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, allow_inf_nan=False)


class Credentials(Model):
    username: str = Field(pattern=r'^[a-zA-Z0-9_.-]{3,40}$')
    password: str = Field(min_length=10, max_length=128)
    device: str = Field(default='SkyShelf', min_length=1, max_length=80, pattern=r'^[^\x00-\x1f]+$')


class Registration(Credentials):
    invite: str = Field(min_length=1, max_length=256)


class State(Model):
    active: bool


class Point(Model):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class Route(Model):
    name: Name
    points: list[Point] = Field(min_length=2, max_length=500)


Number = Annotated[float, Field(ge=-1e6, le=1e6)]
Sample = Annotated[list[Number | int | None], Field(min_length=10, max_length=10)]


class Flight(Model):
    name: Name
    rows: list[Sample] = Field(min_length=1, max_length=3600)

    @field_validator('rows')
    @classmethod
    def check_rows(cls, rows):
        previous = -1
        for row in rows:
            t, lat, lon, _, _, percent, *_ = row
            if not isinstance(t, int) or not previous < t <= 8640000000000000:
                raise ValueError('Время точек должно возрастать')
            previous = t
            if not (lat is None and lon is None):
                if (lat is None or lon is None or abs(lat)>90 or abs(lon)>180 or (lat==0 and lon==0)):
                    raise ValueError('Некорректные координаты')
            if any(v is not None and abs(v)>1e6 for v in row[3:]):
                raise ValueError('Значение вне диапазона')
            if percent is not None and not 0<=percent<=100:
                raise ValueError('Некорректный заряд')
        return rows

    def key(self):
        # Same shortest numeric representation as JavaScript Array.join.
        h = sha256(CSV_HEADER)
        for row in self.rows:
            h.update(rfc8785.dumps(row)[1:-1].replace(b'null',b'') + b'\r\n')
        return h.hexdigest()

    def summary(self):
        rows = self.rows
        meters = 0.0
        for a,b in zip(rows,rows[1:]):
            if a[1] is None or b[1] is None:
                continue
            x = sin(radians(a[1]-b[1])/2)**2
            x += cos(radians(a[1]))*cos(radians(b[1]))*sin(radians(a[2]-b[2])/2)**2
            meters += 12_742_000 * asin(sqrt(min(1.0, x)))

        def values(i):
            return [row[i] for row in rows if row[i] is not None] or [None]

        charge = values(5)
        return dict(points=len(rows), started_ms=rows[0][0], duration_s=(rows[-1][0]-rows[0][0])/1000,
                    distance_m=round(meters, 2), max_altitude_m=max(values(3)), max_speed_ms=max(values(4)),
                    battery_start=charge[0], battery_end=charge[-1], min_voltage=min(values(6)),
                    max_temp=max(values(7)))
