/* eslint-disable no-unused-vars */
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import React, { useState, useRef, useEffect } from "react";
import { toast } from "react-toastify";

import axios from "axios";
import * as XLSX from "xlsx";

import AddIcon from "@mui/icons-material/Add";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";

import { serverBaseAddress } from "../Pages/APIPage";
import SearchBar from "../common/SearchBar";
import ConfirmationDialog from "../common/ConfirmationDialog";
import EmptyCard from "../common/EmptyCard";
import { DataGrid } from "@mui/x-data-grid";
import CustomerLogoPicker, { customerLogoUrl } from "../common/CustomerLogoPicker";

// The logo in the add / edit form: picked, dropped or pasted, shown as a preview, and saved
// right after the customer is saved (a new customer has no id before that)
const LOGO_TYPES = ["image/png", "image/jpeg", "image/gif"];
function FormLogoField({ file, onFile, currentUrl }) {
  const inputRef = useRef(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const pick = (f) => {
    setError("");
    if (!f) return;
    if (!LOGO_TYPES.includes(f.type)) return setError("Use a PNG, JPG or GIF image");
    if (f.size > 2 * 1024 * 1024) return setError("The logo must be smaller than 2 MB");
    onFile(f);
  };
  const shown = preview || currentUrl;
  return (
    <Box
      tabIndex={0}
      onPaste={(e) => {
        const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
        if (item) {
          e.preventDefault();
          pick(item.getAsFile());
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        pick(e.dataTransfer.files[0]);
      }}
      sx={{ ml: "10px", mt: 2, p: 1.5, border: "1px dashed #b0bec5", borderRadius: 2, display: "flex", alignItems: "center", gap: 2 }}
    >
      <Box sx={{ width: 72, height: 72, display: "flex", alignItems: "center", justifyContent: "center", bgcolor: "#f5f7fa", borderRadius: 1 }}>
        {shown ? (
          <img src={shown} alt="logo" style={{ maxWidth: 68, maxHeight: 68, objectFit: "contain" }} />
        ) : (
          <Typography variant="caption" color="text.secondary">
            No logo
          </Typography>
        )}
      </Box>
      <Box sx={{ flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          Company logo (optional)
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div">
          PNG, JPG or GIF, up to 2 MB. Choose a file, drop it here or paste it (Ctrl+V). Used on the quotation.
        </Typography>
        <Box sx={{ mt: 0.5, display: "flex", gap: 1 }}>
          <Button size="small" variant="outlined" onClick={() => inputRef.current?.click()}>
            {shown ? "Change logo" : "Choose logo"}
          </Button>
          {file && (
            <Button size="small" color="inherit" onClick={() => onFile(null)}>
              Undo
            </Button>
          )}
        </Box>
        {error && (
          <Typography variant="caption" color="error">
            {error}
          </Typography>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={LOGO_TYPES.join(",")}
          hidden
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Box>
    </Box>
  );
}

export default function AddCustomerDetails() {
  const [companyName, setCompanyName] = useState("");
  const [toCompanyAddress, setToCompanyAddress] = useState("");
  const [kindAttention, setKindAttention] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerContactNumber, setCustomerContactNumber] = useState("");
  const [customerReferance, setCustomerreferance] = useState("Email");

  const [editCustomerDetailsFields, setEditCustomerDetailsFields] =
    useState(false);
  const [companiesList, setCompaniesList] = useState([]);
  const [uploadedFileName, setUploadedFileName] = useState(null); // Define the uploadedFileName state variable
  const fileInputRef = useRef(null); // Declare fileInputRef
  const [refresh, setRefresh] = useState(false);
  const [editId, setEditId] = useState("");
  const [logoFile, setLogoFile] = useState(null); // a logo picked in the form, saved with it
  const [excelDataAdded, setExcelDataAdded] = useState(false);

  const [filteredCompaniesList, setFilteredCompaniesList] =
    useState(companiesList);
  const [
    searchInputTextOfCustomerDetails,
    setSearchInputTextOfCustomerDetails,
  ] = useState("");
  const [openDeleteCustomerDetailDialog, setOpenDeleteCustomerDetailDialog] =
    useState(false);
  const [deleteItemId, setDeleteItemId] = useState(null);

  const [editFields, setEditFields] = useState(false);

  // Logos (customer_logos): customer id -> updated_at, and the customer whose logo is being changed
  const [logos, setLogos] = useState({});
  const [logoCustomer, setLogoCustomer] = useState(null);
  const loadLogos = () =>
    axios
      .get(`${serverBaseAddress}/api/customer_logos`)
      .then((res) => setLogos(Object.fromEntries(res.data.map((l) => [l.customer_id, l.updated_at]))))
      .catch((error) => console.error("Failed to fetch the logos", error));
  useEffect(() => {
    loadLogos();
  }, []);

  // Function to submit the customer details:
  const onSubmitCustomerDetailsButton = async (e) => {
    e.preventDefault();

    if (
      !companyName ||
      !toCompanyAddress ||
      !kindAttention ||
      !customerId ||
      !customerEmail ||
      !customerReferance
    ) {
      toast.error("Please enter all the fields..!");
      return;
    }

    try {
      const addCompanyDetilsRequest = await axios.post(
        `${serverBaseAddress}/api/addNewCompanyDetails/` + editId,
        {
          companyName,
          toCompanyAddress,
          kindAttention,
          customerEmail,
          customerContactNumber,
          customerId,
          customerReferance,
        },
      );

      if (addCompanyDetilsRequest.status === 200) {
        // the logo picked in the form: saved against the customer just saved
        const savedId = editId || addCompanyDetilsRequest.data?.id;
        if (logoFile && savedId) {
          const form = new FormData();
          form.append("logo", logoFile, logoFile.name || "logo.png");
          try {
            await axios.put(`${serverBaseAddress}/api/customer_logo/${savedId}`, form);
            loadLogos();
          } catch (logoError) {
            toast.warning(`Customer saved, but the logo could not be saved: ${logoError.response?.data?.error || "try again from the Logo column"}`);
          }
        }
        toast.success("Company data added succesfully");
        setRefresh(!refresh);
      } else {
        toast.error("An error occurred while saving the data.");
      }
    } catch (error) {
      console.error("Error details:", error); // Log error details
      if (error.response && error.response.status === 400) {
        toast.error("Database error");
      } else {
        toast.error("An error occurred while saving the data");
      }
    }

    onCancelCustomerDetailsButton();
  };

  // Fetch the data from the table using the useEffect hook:
  useEffect(() => {
    const fetchCompaniesDataList = async () => {
      try {
        const companiesURL = await axios.get(
          `${serverBaseAddress}/api/getCompanyDetails`,
        );
        setCompaniesList(companiesURL.data);
        setFilteredCompaniesList(companiesURL.data);
      } catch (error) {
        console.error("Failed to fetch the data", error);
      }
    };
    fetchCompaniesDataList();
  }, [refresh, excelDataAdded, deleteItemId]);

  function onCancelCustomerDetailsButton() {
    setCompanyName("");
    setToCompanyAddress("");
    setKindAttention("");
    setCustomerEmail("");
    setCustomerContactNumber("");
    setCustomerId("");
    setCustomerreferance("");
    setEditId("");
    setLogoFile(null);
    setEditFields(true);
    setEditCustomerDetailsFields(false);
  }

  // Function to add new customer details
  const addNewCustomerDetailsButton = () => {
    setEditCustomerDetailsFields(true);
  };

  // To upload the data from the excel sheet:
  const handleCustomerFileChange = async (e) => {
    e.preventDefault();

    const file = e.target.files[0];

    setUploadedFileName(file.name); // Update the uploadedFileName state variable

    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const data = e.target.result;
        const workbook = XLSX.read(data, { type: "binary" });

        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];

        // Convert worksheet to an array of arrays & Filter out the first row (headers) from the dataArr
        const dataArr = XLSX.utils
          .sheet_to_json(worksheet, { header: 1 })
          .slice(1);

        // Check if the dataArr has at least one row with two columns (excluding headers)
        if (dataArr.length > 1 && dataArr[0].length === 7) {
          if (dataArr.length > 0) {
            dataArr.forEach(async (row) => {
              const [
                companyName,
                toCompanyAddress,
                kindAttention,
                customerEmail,
                customerContactNumber,
                customerId,
                customerReferance,
              ] = row;

              try {
                const addCompanyRequest = await axios.post(
                  `${serverBaseAddress}/api/addNewCompanyDetails`,
                  {
                    companyName,
                    toCompanyAddress,
                    kindAttention,
                    customerEmail,
                    customerContactNumber,
                    customerId,
                    customerReferance,
                  },
                );

                if (addCompanyRequest.status === 200) {
                  setRefresh(!refresh);
                  /* setModulesList([
                                        ...modulesList,
                                        ...dataArr.map(([moduleName, moduleDescription]) => ({
                                            module_name: moduleName,
                                            module_description: moduleDescription,
                                        })),
                                    ]); */
                } else {
                  toast.error("An error occurred while saving the data.");
                }
              } catch (error) {
                console.error("Error details:", error);
                if (error.response && error.response.status === 400) {
                  toast.error("Database Error");
                } else {
                  toast.error("An error occurred while saving the data.");
                }
              }
            });

            setRefresh(!refresh);
            setExcelDataAdded(true);
            toast.success("Data Added Successfully");
          } else {
            toast.error("All rows are empty or invalid.");
          }
        } else {
          toast.error(
            "The Excel file must have exactly 5 columns (excluding headers).",
          );
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  // Open delete chamber confirmation dialog
  const handleOpenDeleteCustomerDetailDialog = (id) => {
    setDeleteItemId(id);
    setOpenDeleteCustomerDetailDialog(true);
  };

  // Close delete chamber confirmation dialog
  const handleCloseCustomerDetailDialog = () => {
    setDeleteItemId(null);
    setOpenDeleteCustomerDetailDialog(false);
  };

  //Function to use the searchbar filter
  const onChangeOfSearchInputOfCustomerDetails = (e) => {
    const searchText = e.target.value;
    setSearchInputTextOfCustomerDetails(searchText);
    filterDataGridTable(searchText);
  };

  //Function to filter the table
  const filterDataGridTable = (searchValue) => {
    const filtered = companiesList.filter((row) => {
      return Object.values(row).some(
        (value) =>
          value != null &&
          value.toString().toLowerCase().includes(searchValue.toLowerCase()),
      );
    });
    setFilteredCompaniesList(filtered);
  };

  //Function to clear the searchbar filter
  const onClearSearchInputOfCustomerDetailsl = () => {
    setSearchInputTextOfCustomerDetails("");
    setFilteredCompaniesList(companiesList);
  };

  //  Function to edit the company data:
  const editSelectedRow = (row) => {
    setEditFields(true);
    setEditId(row.id);
    setEditCustomerDetailsFields(true);
    setCompanyName(row.company_name);
    setToCompanyAddress(row.company_address);
    setKindAttention(row.contact_person);
    setCustomerEmail(row.customer_email);
    setCustomerContactNumber(row.customer_contact_number);
    setCustomerId(row.company_id);
    setCustomerreferance(row.customer_referance);
  };

  // Function to delete the particular chamber data from the table:
  const deleteSelectedCustomerDetails = () => {
    // axios: sends the login cookie (fetch does not, when the server is on another address)
    axios
      .delete(`${serverBaseAddress}/api/getCompanyDetails/${deleteItemId}`)
      .then((res) => {
        if (res.status === 200) {
          const updatedCompaniesList = companiesList.filter(
            (item) => item.id !== deleteItemId,
          );
          setCompaniesList(updatedCompaniesList);
          // the table shows the filtered list: take the row out there too
          setFilteredCompaniesList((rows) => rows.filter((item) => item.id !== deleteItemId));
          toast.success("Customer Data Deleted Successfully");
          handleCloseCustomerDetailDialog();
        } else {
          toast.error("An error occurred while deleting.");
        }
      })
      .catch((error) => {
        toast.error("An error occurred while deleting.", error);
      });
  };

  const columns = [
    {
      field: "serialNumbers",
      headerName: "SL No",
      width: 60,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "company_name",
      headerName: "Company Name",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "company_address",
      headerName: "Company Address",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "contact_person",
      headerName: "Contact Person Name",
      width: 150,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "customer_email",
      headerName: "Email",
      width: 150,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "customer_contact_number",
      headerName: "Contact Number",
      width: 150,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "company_id",
      headerName: "Company ID",
      width: 150,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "customer_referance",
      headerName: "Customer Referance",
      width: 150,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "logo",
      headerName: "Logo",
      width: 110,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      sortable: false,
      renderCell: (params) =>
        logos[params.row.id] ? (
          <Tooltip title="Change the logo" arrow>
            <img
              src={customerLogoUrl(params.row.id, logos[params.row.id])}
              alt="logo"
              onClick={() => setLogoCustomer(params.row)}
              style={{ maxWidth: 90, maxHeight: 40, objectFit: "contain", cursor: "pointer", verticalAlign: "middle" }}
            />
          </Tooltip>
        ) : (
          <Button size="small" onClick={() => setLogoCustomer(params.row)}>
            Add
          </Button>
        ),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 100,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      renderCell: (params) => (
        <div>
          <IconButton onClick={() => editSelectedRow(params.row)}>
            <EditIcon />
          </IconButton>
          <IconButton
            onClick={() => handleOpenDeleteCustomerDetailDialog(params.row.id)}
          >
            <DeleteIcon />
          </IconButton>
        </div>
      ),
    },
  ];

  const addSerialNumbersToRows = (data) => {
    return data.map((item, index) => ({
      ...item,
      serialNumbers: index + 1,
    }));
  };

  const customersDataWithSerialNumbers = addSerialNumbersToRows(
    filteredCompaniesList,
  );

  const handleExportCustomerDetailsToExcel = () => {
    if (companiesList.length === 0) {
      toast.info("No customer data available to export");
      return;
    }

    const exportRows = addSerialNumbersToRows(companiesList).map((row) => ({
      "SL No": row.serialNumbers,
      "Company Name": row.company_name || "",
      "Company Address": row.company_address || "",
      "Contact Person Name": row.contact_person || "",
      "Email": row.customer_email || "",
      "Contact Number": row.customer_contact_number || "",
      "Company ID": row.company_id || "",
      "Customer Referance": row.customer_referance || "",
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Customer Details");
    XLSX.writeFile(workbook, "customer-details-all-data.xlsx");
    toast.success("Customer details exported successfully");
  };

  return (
    <div>
      <Box>
        <Divider>
          <Typography variant="h5" sx={{ color: "#003366" }}>
            {" "}
            Company / Customer Details{" "}
          </Typography>
        </Divider>

        {editCustomerDetailsFields && (
          <Dialog
            open={editCustomerDetailsFields}
            onClose={onCancelCustomerDetailsButton}
            aria-labelledby="customer-details-dialog"
          >
            <DialogTitle id="customer-details-dialog">
              {editFields ? "Edit Customer Details" : "Add Customer Details"}
            </DialogTitle>

            <DialogContent>
              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                label="Company Name"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={toCompanyAddress}
                onChange={(e) => setToCompanyAddress(e.target.value)}
                label="Company Address"
                margin="normal"
                fullWidth
                multiline={true}
                rows={3}
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={kindAttention}
                onChange={(e) => setKindAttention(e.target.value)}
                label="Contact Person"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                label="Customer Email"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={customerContactNumber}
                onChange={(e) => setCustomerContactNumber(e.target.value)}
                label="Contact Number"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                label="Company Code"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <TextField
                sx={{
                  marginBottom: "5px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                value={customerReferance}
                onChange={(e) => setCustomerreferance(e.target.value)}
                label="Customer Referance"
                margin="normal"
                fullWidth
                variant="outlined"
                autoComplete="on"
              />

              <FormLogoField
                file={logoFile}
                onFile={setLogoFile}
                currentUrl={editId && logos[editId] ? customerLogoUrl(editId, logos[editId]) : ""}
              />
            </DialogContent>

            <DialogActions align="center">
              <Button
                sx={{
                  marginBottom: "10px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                variant="contained"
                color="primary"
                onClick={onCancelCustomerDetailsButton}
              >
                Cancel
              </Button>
              <Button
                sx={{
                  marginBottom: "10px",
                  marginLeft: "10px",
                  borderRadius: 3,
                }}
                variant="contained"
                color="secondary"
                type="submit"
                onClick={onSubmitCustomerDetailsButton}
              >
                Submit
              </Button>
            </DialogActions>
          </Dialog>
        )}

        <Box sx={{ mx: 2, mb: 2, mt: 4 }}>
          <Grid
            container
            spacing={1}
            alignItems="center"
            justifyContent="flex-end"
          >
            {!editCustomerDetailsFields && (
              <>
                <Grid item>
                  <IconButton variant="contained" size="large">
                    <Tooltip title="Add Company Details" arrow type="submit">
                      <AddIcon
                        fontSize="inherit"
                        onClick={addNewCustomerDetailsButton}
                      />
                    </Tooltip>
                  </IconButton>
                </Grid>

                <Grid item>
                  <input
                    type="file"
                    accept=".xls, .xlsx" // Limit file selection to Excel files
                    onChange={handleCustomerFileChange}
                    style={{ display: "none" }} // Hide the input element
                    ref={fileInputRef}
                  />
                  <IconButton variant="contained" size="large">
                    <Tooltip title="Upload Excel" arrow>
                      <UploadFileIcon
                        fontSize="inherit"
                        onClick={() => fileInputRef.current.click()}
                      />
                    </Tooltip>
                  </IconButton>
                </Grid>

                <Grid item>
                  <IconButton variant="contained" size="large">
                    <Tooltip title="Export Excel" arrow>
                      <FileDownloadIcon
                        fontSize="inherit"
                        onClick={handleExportCustomerDetailsToExcel}
                      />
                    </Tooltip>
                  </IconButton>
                </Grid>
              </>
            )}

            <Grid item xs={12} md={4} container justifyContent="flex-end">
              <SearchBar
                placeholder="Search"
                searchInputText={searchInputTextOfCustomerDetails}
                onChangeOfSearchInput={onChangeOfSearchInputOfCustomerDetails}
                onClearSearchInput={onClearSearchInputOfCustomerDetailsl}
              />
            </Grid>
          </Grid>
        </Box>

        <Dialog open={!!logoCustomer} onClose={() => setLogoCustomer(null)} maxWidth="sm" fullWidth>
          <DialogTitle>Logo of {logoCustomer?.company_name}</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" mb={1.5}>
              Used on this customer's quotations when the document is downloaded.
            </Typography>
            {logoCustomer && (
              <CustomerLogoPicker
                customerId={logoCustomer.id}
                hasLogo={!!logos[logoCustomer.id]}
                version={logos[logoCustomer.id]}
                onChange={loadLogos}
              />
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setLogoCustomer(null)}>Close</Button>
          </DialogActions>
        </Dialog>

        <ConfirmationDialog
          open={openDeleteCustomerDetailDialog}
          onClose={handleCloseCustomerDetailDialog}
          onConfirm={deleteSelectedCustomerDetails}
          title="Delete Confirmation"
          contentText="Are you sure you want to delete this customer data?"
          confirmButtonText="Delete"
          cancelButtonText="Cancel"
        />

        {filteredCompaniesList && filteredCompaniesList.length === 0 ? (
          <EmptyCard message="Company Data not found" />
        ) : (
          <Box
            sx={{
              "height": 500,
              "width": "100%",
              "& .custom-header-color": {
                backgroundColor: "#476f95",
                color: "whitesmoke",
                fontWeight: "bold",
                fontSize: "15px",
              },
              "mt": 2,
              "mb": 2,
            }}
          >
            <DataGrid
              rows={customersDataWithSerialNumbers}
              columns={columns}
              pageSize={5}
              rowsPerPageOptions={[5, 10, 20]}
            />
          </Box>
        )}
      </Box>
    </div>
  );
}
