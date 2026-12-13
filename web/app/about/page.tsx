import Link from "next/link";

export const metadata = { title: "About - CyberDivert" };

export default function About() {
  return (
    <div className="page">
      <h1>About CyberDivert</h1>
      <p>
        When a hospital is taken offline by a cyberattack, CyberDivert shows where its ambulances could go and which
        neighbors would overload. It was built for the Blind Spot hackathon, December 2026.
      </p>

      <h2>Use</h2>
      <p>
        This is a demonstration. Do not use it to dispatch ambulances or to choose where to get care. In an emergency,
        call 911. Patient counts, ambulance counts, capacity limits and drive times are estimates or simulated, and are
        not reports about any hospital. The site comes with no warranty.
      </p>

      <h2>Privacy</h2>
      <ul>
        <li>No accounts, forms, cookies, analytics or ads, and nothing is saved in your browser by the app.</li>
        <li>The hospitals you take offline and your settings are kept in the page address, so a link can be shared.</li>
        <li>
          Map tiles and aerial photos load from Esri, which receives your IP address and the area you are viewing. See{" "}
          <a href="https://www.esri.com/en-us/privacy/overview">Esri&apos;s privacy information</a>.
        </li>
        <li>The company hosting this site may log requests, including your IP address and the page address.</li>
      </ul>

      <h2>Data and credits</h2>
      <ul>
        <li>
          Hospital list, emergency volume and visit times: <a href="https://data.cms.gov/provider-data/">CMS Provider Data</a>.
        </li>
        <li>Hospital locations: U.S. Census Geocoder, with some from OpenStreetMap.</li>
        <li>
          Road routes and drive times: <a href="https://project-osrm.org/">OSRM</a>, using data &copy;{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.
        </li>
        <li>Map tiles and aerial photos: Esri and its data providers.</li>
      </ul>

      <p>
        <Link className="button primary" href="/">Go to the map</Link>
      </p>
    </div>
  );
}
